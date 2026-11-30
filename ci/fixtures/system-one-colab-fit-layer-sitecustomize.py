"""Controlled fitter output for the System One Colab launcher mechanism test."""
import hashlib
import json
import os
from pathlib import Path
import sys

_FITTER = os.environ.get('S1_COLAB_FIT_LAYER_SCRIPT')
if (_FITTER and sys.argv and os.path.normcase(os.path.realpath(sys.argv[0]))
        == os.path.normcase(os.path.realpath(_FITTER))
        and os.environ.get('S1_COLAB_FIT_LAYER_FIXTURE') == '1'):
    try:
        names = ('--run-dir', '--data-dir', '--task', '--holdout')
        args = sys.argv[1:]
        if len(args) != len(names) * 2:
            raise ValueError('expected run-dir, data-dir, task, and holdout exactly once')
        values = {}
        for name, value in zip(args[::2], args[1::2]):
            if name not in names or name in values or not value:
                raise ValueError('expected run-dir, data-dir, task, and holdout exactly once')
            values[name] = value
        if set(values) != set(names):
            raise ValueError('expected run-dir, data-dir, task, and holdout exactly once')

        run_dir = Path(values['--run-dir'])
        data_dir = Path(values['--data-dir'])
        task = values['--task']
        if task not in ('validity', 'intent', 'tier'):
            raise ValueError('unknown fixture task')
        report_path = run_dir / 'train-report.json'
        report = json.loads(report_path.read_text(encoding='utf-8'))
        if report.get('task') != task or not isinstance(report.get('catalog'), list):
            raise ValueError('fixture trainer report is invalid')
        checkpoint_path = run_dir / 'harness-routing-v1.safetensors'
        scores_path = run_dir / 'val-scores.jsonl'
        for required in (checkpoint_path, scores_path, Path(values['--holdout'])):
            if not required.is_file():
                raise ValueError('fixture fitter input is missing')

        digest = lambda file: hashlib.sha256(Path(file).read_bytes()).hexdigest()
        label_file = 'labels-intent.jsonl' if task == 'intent' else 'labels.jsonl'
        datasets = {name: digest(data_dir / name) for name in ('prompts.jsonl', label_file)}
        validation = [json.loads(line) for line in scores_path.read_text(encoding='utf-8').splitlines() if line.strip()]
        layered_path = run_dir / 'val-scores-layered.jsonl'
        layered_path.write_text(''.join(json.dumps(row, separators=(',', ':')) + '\n' for row in validation), encoding='utf-8')
        layer_path = run_dir / 'layer.json'
        layer_path.write_text(json.dumps({
            'schemaVersion': 1, 'kind': 'echl-h', 'stage': task, 'options': report['catalog'],
            'temperature': 1, 'bias': None, 'alpha': 0, 'k': 15, 'ngrams': [3, 4, 5],
            'maxChars': 2000, 'index': [],
            'fit': {'candidate': 'H-temp', 'heldOutRows': len(validation), 'nll': 0.2, 'baseNll': 0.3, 'oof': True},
        }, separators=(',', ':')) + '\n', encoding='utf-8')
        outcome = {
            'schemaVersion': 1, 'task': task, 'outcome': 'layer', 'datasetSha256': datasets,
            'checkpointSha256': digest(checkpoint_path), 'checkpointConfigSha256': digest(run_dir / 'harness-routing-v1.json'),
            'trainerReportSha256': digest(report_path),
            'holdoutSha256': digest(values['--holdout']), 'validationIds': [row['id'] for row in validation],
            'folds': [], 'candidate': 'H-temp', 'temperature': 1, 'alpha': 0,
            'baseNll': 0.3, 'selectedNll': 0.2, 'layerSha256': digest(layer_path),
            'calibrationInput': 'val-scores-layered.jsonl', 'calibrationInputSha256': digest(layered_path),
        }
        (run_dir / 'layer-outcome.json').write_text(json.dumps(outcome, indent=2) + '\n', encoding='utf-8')
        with open(os.environ['S1_COLAB_FIT_LAYER_LOG'], 'a', encoding='utf-8') as stream:
            stream.write(json.dumps({'task': task, 'runDir': str(run_dir)}) + '\n')
    except Exception as error:
        sys.stderr.write('S1 Colab fixture fitter: ' + str(error) + '\n')
        sys.stderr.flush()
        sys.stdout.flush()
        os._exit(2)
    sys.stdout.flush()
    sys.stderr.flush()
    os._exit(0)
