#!/usr/bin/env python3
"""Fit the H layer on validation rows and write deterministic two-fold OOF scores."""
import argparse
import hashlib
import importlib.util
import json
import math
from pathlib import Path
import sys
import subprocess
import shutil

sys.dont_write_bytecode = True
REPO = Path(__file__).resolve().parents[1]
PATH_HELPER = REPO / 'scripts' / 'system-one-skill-path.js'


def core_file(relative):
    node = shutil.which('node')
    if not node:
        raise RuntimeError('System One skill paths are unavailable')
    return Path(subprocess.check_output([node, str(PATH_HELPER), *relative.split('/')], text=True).strip())
TASKS = ('validity', 'intent', 'tier')
CANDIDATES = (('H-temp', True, False), ('H-bias', True, True), ('H-knn', False, False),
              ('H-temp+knn', True, False), ('H-bias+knn', True, True))
ALPHAS = tuple(i / 10 for i in range(11))


def load_module(name, file):
    spec = importlib.util.spec_from_file_location(name, file)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def load_layer_api():
    return load_module('system_one_layer', core_file('scripts/system-one/layer.py'))


def fold_for(row_id):
    return int(hashlib.sha256(row_id.encode('utf-8')).hexdigest(), 16) % 2


def trainer_targets(row, task, catalog, trainer, target='label', gold_row=None):
    """Attach the trainer's gold and target vector to one row for every fit consumer."""
    truth = gold_row if gold_row is not None else row
    result = {**row, '_targets': trainer.build_targets(row, catalog, task, target),
              '_trainer_gold': trainer.target_gold(truth, task)}
    if task == 'intent' and truth.get('secondary'):
        result['secondary'] = truth['secondary']
    return result


def positives(row, task):
    targets = row['_targets']
    if task == 'validity':
        return (1,) if targets[0] > 0 else (0,)
    return tuple(index for index, value in enumerate(targets) if value > 0)


def row_nll(rows, predictions, task):
    if not rows:
        raise ValueError('empty-fold')
    loss = 0.0
    for row in rows:
        q = predictions[row['id']]
        loss -= math.log(max(1e-9, max(q[i] for i in positives(row, task))))
    return loss / len(rows)


def nll_evidence(selected, rows, oof_predictions, task):
    """Name recipe-selection loss separately from cross-fit validation loss."""
    return {'fitNll': selected['nll'], 'fitNllSource': 'full-validation-recipe-selection',
            'baseFitNll': selected['baseNll'], 'baseFitNllSource': 'full-validation-base-scores',
            'oofNll': row_nll(rows, oof_predictions, task),
            'oofNllSource': 'two-fold-cross-fit-validation'}


def _layered_scores(logits, row, task, recipe, knn, layer_api, neighbor_distribution=None):
    q = layer_api.transform(logits, task, recipe['temperature'], recipe['bias'])
    if recipe['alpha']:
        distribution = neighbor_distribution if neighbor_distribution is not None else knn.dist(row['text'], len(q))
        q = layer_api.blend(q, distribution, recipe['alpha'])
    return q


def precompute_knn(rows, task, knn, logits_by_id):
    return {row['id']: knn.dist(row['text'], len(logits_by_id[row['id']]) + (task == 'validity')) for row in rows}


def assert_base_nll_matches(fitter_nll, trainer_nll):
    if not math.isfinite(fitter_nll) or not math.isfinite(trainer_nll) or abs(fitter_nll - trainer_nll) > 1e-3:
        raise ValueError(f'base-nll-mismatch: fitter={fitter_nll:.6f} trainer={trainer_nll:.6f} tolerance=0.001')


def raw_scores(logits):
    return [1.0 / (1.0 + math.exp(-max(-80.0, min(80.0, value)))) for value in logits]


def oof_score_space(candidate):
    return 'h-transform-v2' if candidate != 'keep-base' else None


def select_recipe(rows, logits_by_id, task, knn, layer_api, fit_parameters, neighbor_distributions=None):
    """Select temp/bias/alpha and keep-base using only the supplied rows."""
    if not rows:
        raise ValueError('empty-fold')
    width = len(logits_by_id[rows[0]['id']])
    base = {row['id']: layer_api.transform(logits_by_id[row['id']], task) for row in rows}
    base_nll = row_nll(rows, base, task)
    best = None
    for name, uses_temp, use_bias in CANDIDATES:
        uses_knn = name in ('H-knn', 'H-temp+knn', 'H-bias+knn')
        temperature, bias = fit_parameters(rows, logits_by_id, task, use_bias) if uses_temp else (1.0, None)
        if not math.isfinite(temperature) or temperature <= 0 or (bias is not None
                and any(not math.isfinite(float(value)) for value in bias)):
            raise ValueError('layer-fit-parameters-invalid')
        recipe = {'candidate': name, 'temperature': temperature, 'bias': bias, 'alpha': 0.0}
        if uses_knn:
            chosen = None
            for alpha in ALPHAS:
                trial = {**recipe, 'alpha': alpha}
                q = {row['id']: _layered_scores(logits_by_id[row['id']], row, task, trial, knn, layer_api,
                                                  (neighbor_distributions or {}).get(row['id']))
                     for row in rows}
                nll = row_nll(rows, q, task)
                if chosen is None or nll < chosen['nll']:
                    chosen = {'recipe': trial, 'nll': nll}
            recipe = chosen['recipe']
            nll = chosen['nll']
        else:
            q = {row['id']: _layered_scores(logits_by_id[row['id']], row, task, recipe, knn, layer_api,
                                              (neighbor_distributions or {}).get(row['id']))
                 for row in rows}
            nll = row_nll(rows, q, task)
        if best is None or nll < best['nll']:
            best = {'recipe': recipe, 'nll': nll}
    if best['nll'] >= base_nll:
        return {'candidate': 'keep-base', 'temperature': 1.0, 'bias': None, 'alpha': 0.0,
                'nll': base_nll, 'baseNll': base_nll}
    return {**best['recipe'], 'nll': best['nll'], 'baseNll': base_nll}


def cross_fit(rows, logits_by_id, task, knn, layer_api, fit_parameters, neighbor_distributions=None):
    ids = [row['id'] for row in rows]
    if not rows or len(ids) != len(set(ids)) or set(ids) != set(logits_by_id):
        raise ValueError('validation-ids-mismatch')
    folds = [[row for row in rows if fold_for(row['id']) == fold] for fold in (0, 1)]
    if any(not fold for fold in folds):
        raise ValueError('empty-fold')
    predictions = {}
    recipes = []
    for reserved in folds:
        reserved_ids = {row['id'] for row in reserved}
        training = [row for row in rows if row['id'] not in reserved_ids]
        recipe = select_recipe(training, logits_by_id, task, knn, layer_api, fit_parameters, neighbor_distributions)
        recipes.append({'reservedIds': [row['id'] for row in reserved], 'recipe': recipe})
        for row in reserved:
            logits = logits_by_id[row['id']]
            if recipe['candidate'] == 'keep-base':
                if task == 'validity':
                    # Validity has one invalid logit; preserve its legacy single-score shape.
                    predictions[row['id']] = raw_scores(logits)
                else:
                    # This is a fold-local normalized baseline, not the deployed no-layer path.
                    # Keep its score space aligned with the H layer used by other folds.
                    identity = {'temperature': 1.0, 'bias': None, 'alpha': 0.0}
                    scores = _layered_scores(logits, row, task, identity, knn, layer_api,
                                             (neighbor_distributions or {}).get(row['id']))
                    predictions[row['id']] = scores
            else:
                scores = _layered_scores(logits, row, task, recipe, knn, layer_api,
                                         (neighbor_distributions or {}).get(row['id']))
                predictions[row['id']] = [scores[1]] if task == 'validity' else scores
    if set(predictions) != set(ids) or len(predictions) != len(rows):
        raise ValueError('validation-ids-mismatch')
    return recipes, predictions


def build_index(prompts, labels, task, catalog, trainer, target='label'):
    joined = trainer.eligible_rows(trainer.join(prompts, labels), task)
    index = []
    for row in joined:
        if row.get('split') != 'train':
            continue
        index.append({'text': row['text'], 'target': trainer_targets(row, task, catalog, trainer, target)['_targets']})
    return index


def score_rows(rows, options, task, predictions):
    result = []
    for row in rows:
        record = {'id': row['id'], 'gold': row['_trainer_gold'],
                  'scores': {option: float(value) for option, value in zip(options, predictions[row['id']], strict=True)}}
        if task == 'intent' and row.get('secondary'):
            record['secondary'] = row['secondary']
        result.append(record)
    return result


def fit_temp_bias(rows, logits_by_id, task, use_bias):
    import torch
    torch.set_num_threads(1)
    logits = torch.tensor([logits_by_id[row['id']] for row in rows], dtype=torch.float64)
    log_temperature = torch.zeros(1, dtype=torch.float64, requires_grad=True)
    bias = torch.zeros(logits.shape[1], dtype=torch.float64, requires_grad=use_bias)
    parameters = [log_temperature] + ([bias] if use_bias else [])
    optimizer = torch.optim.Adam(parameters, lr=0.05)
    for _ in range(300):
        p = torch.sigmoid(logits / log_temperature.exp() + bias)
        if task == 'validity':
            q = torch.cat([1 - p, p], dim=1)
        else:
            q = p / p.sum(dim=1, keepdim=True).clamp_min(1e-9)
        selected = torch.stack([q[i, list(positives(row, task))].max() for i, row in enumerate(rows)]).clamp_min(1e-9)
        loss = -selected.log().mean()
        optimizer.zero_grad()
        loss.backward()
        optimizer.step()
    return float(log_temperature.detach().exp()), bias.detach().tolist() if use_bias else None


def load_data(data_dir, run_dir, task, holdout, trainer):
    data_dir = Path(data_dir)
    run_dir = Path(run_dir)
    report = json.loads((run_dir / 'train-report.json').read_text(encoding='utf-8'))
    config_bytes = (run_dir / 'harness-routing-v1.json').read_bytes()
    checkpoint_config_sha256 = hashlib.sha256(config_bytes).hexdigest()
    checkpoint = json.loads(config_bytes)
    if not isinstance(checkpoint, dict) or not isinstance(checkpoint.get('config'), dict) \
            or not isinstance(checkpoint.get('metadata'), dict):
        raise ValueError('checkpoint-metadata-mismatch')
    target = report.get('target', 'label')
    label_file = 'labels-intent-scores.jsonl' if task == 'intent' and target == 'scores' else \
        'labels-intent.jsonl' if task == 'intent' else 'labels.jsonl'
    file_names = ('prompts.jsonl', label_file)
    dataset_hashes = {name: trainer.sha256_file(data_dir / name) for name in file_names}
    if report.get('task') != task or report.get('datasets') != dataset_hashes:
        raise ValueError('dataset-identity-mismatch')
    metadata = checkpoint['metadata']
    if metadata.get('task') != task or metadata.get('target') != target \
            or metadata.get('catalog') != report.get('catalog') \
            or metadata.get('datasets') != report.get('datasets') or checkpoint.get('config') != report.get('config'):
        raise ValueError('checkpoint-metadata-mismatch')
    catalog = trainer.catalog_for(task, holdout)
    options = [item['id'] for item in catalog]
    if report.get('catalog') != options:
        raise ValueError('catalog-identity-mismatch')
    prompts = trainer.load_jsonl(data_dir / 'prompts.jsonl')
    labels = trainer.load_jsonl(data_dir / label_file)
    joined = trainer.eligible_rows(trainer.join(prompts, labels), task)
    validation = [row for row in joined if row.get('split') == 'validation']
    if not validation or any(not isinstance(row.get('text'), str) for row in validation):
        raise ValueError('validation-split-empty')
    if report.get('counts', {}).get('validation') != len(validation):
        raise ValueError('validation-count-mismatch')
    intent_truth = {}
    if task == 'intent':
        intent_truth = {row['id']: row for row in trainer.load_jsonl(data_dir / 'labels-intent.jsonl')}
    scores = [json.loads(line) for line in (run_dir / 'val-scores.jsonl').read_text(encoding='utf-8').splitlines() if line.strip()]
    score_ids = [row.get('id') for row in scores]
    validation_ids = [row['id'] for row in validation]
    if len(score_ids) != len(set(score_ids)) or set(score_ids) != set(validation_ids):
        raise ValueError('validation-ids-mismatch')
    score_by_id = {row['id']: row for row in scores}
    for row in validation:
        truth = intent_truth.get(row['id']) if task == 'intent' else row
        if truth is None:
            raise ValueError('validation-label-mismatch')
        score = score_by_id[row['id']]
        targeted = trainer_targets(row, task, catalog, trainer, target, truth)
        if score.get('gold') != targeted['_trainer_gold']:
            raise ValueError('validation-label-mismatch')
        if list(score.get('scores', {})) != options:
            raise ValueError('validation-catalog-mismatch')
        row.update(targeted)
    for row in validation:
        row['options'] = options
    train_rows = [row for row in joined if row.get('split') == 'train']
    if not train_rows or set(row['id'] for row in train_rows) & set(validation_ids):
        raise ValueError('index-split-mismatch')
    index = build_index(prompts, labels, task, catalog, trainer, target)
    if any(not math.isfinite(float(value)) for item in index for value in item['target']):
        raise ValueError('index-target-invalid')
    return report, checkpoint['config'], catalog, validation, index, score_by_id, checkpoint_config_sha256


def infer_logits(run_dir, rows, catalog, config):
    import torch
    from cua_s1.model import ChoiceExample, load_checkpoint
    torch.set_num_threads(1)
    torch.use_deterministic_algorithms(True)
    checkpoint = Path(run_dir) / 'harness-routing-v1.safetensors'
    model, collator, _ = load_checkpoint(checkpoint, 'cpu')
    model.eval()
    options = tuple(item['text'] for item in catalog)
    logits = {}
    with torch.inference_mode():
        for start in range(0, len(rows), 16):
            batch = rows[start:start + 16]
            examples = [ChoiceExample(context=row['text'], options=options, label=0) for row in batch]
            outputs = model(collator(examples)).float().tolist()
            for row, output in zip(batch, outputs, strict=True):
                if not output or any(not math.isfinite(float(value)) for value in output):
                    raise ValueError('checkpoint-logits-invalid')
                logits[row['id']] = [float(value) for value in output]
    return logits


def write_private(file, text):
    file = Path(file)
    data = text.encode('utf-8')
    if file.name == 'layer.json' and len(data) > 32 * 1024 * 1024:
        raise ValueError('layer-artifact-too-large')
    file.write_text(text, encoding='utf-8')
    if file.stat().st_mode & 0o077:
        file.chmod(0o600)


def fit_layer(run_dir, data_dir, task, holdout):
    trainer = load_module('system_one_train', REPO / 'scripts/system-one-train.py')
    layer_api = load_layer_api()
    report, config, catalog, rows, index, trainer_scores, checkpoint_config_sha256 = load_data(
        data_dir, run_dir, task, holdout, trainer)
    logits_by_id = infer_logits(run_dir, rows, catalog, config)
    if trainer.sha256_file(Path(run_dir) / 'harness-routing-v1.json') != checkpoint_config_sha256:
        raise ValueError('checkpoint-config-changed-during-fit')
    base = {row['id']: layer_api.transform(logits_by_id[row['id']], task) for row in rows}
    trainer_base = {}
    for row in rows:
        values = [float(trainer_scores[row['id']]['scores'][option]) for option in report['catalog']]
        trainer_base[row['id']] = [1.0 - values[0], values[0]] if task == 'validity' else \
            [value / (sum(values) or 1.0) for value in values]
    assert_base_nll_matches(row_nll(rows, base, task), row_nll(rows, trainer_base, task))
    knn = layer_api.KnnIndex(index, task)
    neighbor_distributions = precompute_knn(rows, task, knn, logits_by_id)
    recipes, oof = cross_fit(rows, logits_by_id, task, knn, layer_api, fit_temp_bias, neighbor_distributions)
    final = select_recipe(rows, logits_by_id, task, knn, layer_api, fit_temp_bias, neighbor_distributions)
    evidence = nll_evidence(final, rows, oof, task)
    output_rows = score_rows(rows, report['catalog'], task, oof)
    output = Path(run_dir)
    write_private(output / 'val-scores-layered.jsonl', ''.join(json.dumps(row, separators=(',', ':')) + '\n' for row in output_rows))
    outcome = {'schemaVersion': 1, 'task': task, 'datasetSha256': report['datasets'],
               'checkpointSha256': trainer.sha256_file(output / 'harness-routing-v1.safetensors'),
               'checkpointConfigSha256': checkpoint_config_sha256,
               'trainerReportSha256': trainer.sha256_file(output / 'train-report.json'),
               'holdoutSha256': trainer.sha256_file(holdout),
               'validationIds': [row['id'] for row in rows], 'folds': recipes,
               'candidate': final['candidate'], 'temperature': final['temperature'], 'alpha': final['alpha'],
               'baseNll': final['baseNll'], 'selectedNll': final['nll'],
               **evidence,
               'oofScoreSpace': oof_score_space(final['candidate'])}
    if final['candidate'] == 'keep-base':
        for filename in ('layer.json', 'val-scores-layered.jsonl'):
            if (output / filename).exists() and filename != 'val-scores-layered.jsonl':
                (output / filename).unlink()
        outcome['outcome'] = 'keep-base'
        write_private(output / 'layer-outcome.json', json.dumps(outcome, indent=2) + '\n')
        return outcome
    layer = {'schemaVersion': 1, 'kind': 'echl-h', 'stage': task, 'options': report['catalog'],
             'temperature': final['temperature'], 'bias': final['bias'], 'alpha': final['alpha'],
             'k': 15, 'ngrams': [3, 4, 5], 'maxChars': 2000, 'index': index,
             'fit': {'candidate': final['candidate'], 'heldOutRows': len(rows), 'nll': final['nll'],
                     'baseNll': final['baseNll'], 'oof': True, **evidence}}
    write_private(output / 'layer.json', json.dumps(layer, separators=(',', ':')) + '\n')
    outcome['outcome'] = 'layer'
    outcome['layerSha256'] = trainer.sha256_file(output / 'layer.json')
    write_private(output / 'layer-outcome.json', json.dumps(outcome, indent=2) + '\n')
    return outcome


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--run-dir', required=True)
    parser.add_argument('--data-dir', required=True)
    parser.add_argument('--task', choices=TASKS, required=True)
    parser.add_argument('--holdout', required=True)
    args = parser.parse_args(argv)
    try:
        result = fit_layer(args.run_dir, args.data_dir, args.task, args.holdout)
    except Exception as error:
        print(f'system-one-fit-layer: {error}', file=sys.stderr)
        return 1
    print(json.dumps({key: value for key, value in result.items() if key not in ('folds', 'validationIds')}))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
