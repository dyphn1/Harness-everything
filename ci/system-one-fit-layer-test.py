#!/usr/bin/env python3
"""Synthetic tests for the System One H fitting pipeline; no private inputs or torch required."""
import importlib.util
import hashlib
import json
from pathlib import Path
import tempfile
import unittest

SCRIPT = Path(__file__).resolve().parents[1] / 'scripts' / 'system-one-fit-layer.py'
SPEC = importlib.util.spec_from_file_location('system_one_fit_layer', SCRIPT)
FIT = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(FIT)
SCORE_SPEC = importlib.util.spec_from_file_location(
    'system_one_cycle_score', Path(__file__).resolve().parents[1] / 'scripts/system-one-cycle/score.py')
SCORE = importlib.util.module_from_spec(SCORE_SPEC)
SCORE_SPEC.loader.exec_module(SCORE)


class LayerApi:
    @staticmethod
    def transform(logits, task, temperature=1.0, bias=None):
        values = [value / temperature + (bias[i] if bias else 0.0) for i, value in enumerate(logits)]
        if task == 'validity':
            p = 1 / (1 + __import__('math').exp(-values[0]))
            return [1 - p, p]
        exps = [__import__('math').exp(value) for value in values]
        return [value / sum(exps) for value in exps]

    @staticmethod
    def blend(q, d, alpha):
        values = [(1 - alpha) * a + alpha * b for a, b in zip(q, d)]
        total = sum(values)
        return [value / total for value in values]


class Knn:
    @staticmethod
    def dist(_text, width):
        return [1 / width] * width


def fake_fit(rows, _logits, _task, use_bias):
    if not use_bias:
        return 1.0, None
    if _task == 'validity':
        return 1.0, [2.0 if all(row['gold'] == 'invalid' for row in rows) else -2.0]
    first = sum(row['gold'] == row['options'][0] for row in rows)
    second = len(rows) - first
    return 1.0, ([2.0, -2.0] if first >= second else [-2.0, 2.0])


def rows_for_folds():
    rows = []
    for fold in (0, 1):
        number = 0
        while len([row for row in rows if FIT.fold_for(row['id']) == fold]) < 2:
            row_id = f'fold-{fold}-row-{number}'
            number += 1
            if FIT.fold_for(row_id) != fold:
                continue
            rows.append({'id': row_id, 'text': row_id, 'gold': 'a', 'options': ['a', 'b']})
    return rows


class FitLayerTest(unittest.TestCase):
    def test_two_fold_crossfit_selects_inside_each_fold_and_covers_every_id_once(self):
        rows = rows_for_folds()
        logits = {row['id']: [0.0, 0.0] for row in rows}
        recipes, predictions = FIT.cross_fit(rows, logits, 'tier', Knn(), LayerApi, fake_fit)
        self.assertEqual(len(recipes), 2)
        self.assertEqual(len(predictions), len(rows))
        self.assertEqual(set(predictions), {row['id'] for row in rows})
        for fold in (0, 1):
            item = next(recipe for recipe in recipes if FIT.fold_for(recipe['reservedIds'][0]) == fold)
            self.assertEqual({FIT.fold_for(row_id) for row_id in item['reservedIds']}, {fold})

    def test_changing_reserved_fold_gold_does_not_change_its_recipe_or_scores(self):
        rows = rows_for_folds()
        logits = {row['id']: [0.0, 0.0] for row in rows}
        recipes_a, scores_a = FIT.cross_fit(rows, logits, 'tier', Knn(), LayerApi, fake_fit)
        changed = [dict(row, gold='b') if FIT.fold_for(row['id']) == 1 else row for row in rows]
        recipes_b, scores_b = FIT.cross_fit(changed, logits, 'tier', Knn(), LayerApi, fake_fit)
        fold_a = next(item for item in recipes_a if FIT.fold_for(item['reservedIds'][0]) == 1)
        fold_b = next(item for item in recipes_b if FIT.fold_for(item['reservedIds'][0]) == 1)
        self.assertEqual(fold_a['recipe'], fold_b['recipe'])
        for row_id in fold_a['reservedIds']:
            self.assertEqual(scores_a[row_id], scores_b[row_id])

    def test_changing_other_fold_gold_can_change_the_reserved_fold_recipe(self):
        rows = rows_for_folds()
        logits = {row['id']: [0.0, 0.0] for row in rows}
        recipes_a, _ = FIT.cross_fit(rows, logits, 'tier', Knn(), LayerApi, fake_fit)
        changed = [dict(row, gold='b') if FIT.fold_for(row['id']) == 0 else row for row in rows]
        recipes_b, _ = FIT.cross_fit(changed, logits, 'tier', Knn(), LayerApi, fake_fit)
        fold_a = next(item for item in recipes_a if FIT.fold_for(item['reservedIds'][0]) == 1)
        fold_b = next(item for item in recipes_b if FIT.fold_for(item['reservedIds'][0]) == 1)
        self.assertNotEqual(fold_a['recipe']['bias'], fold_b['recipe']['bias'])

    def test_empty_fold_is_rejected(self):
        rows = [{'id': 'only-row', 'text': 'only-row', 'gold': 'a', 'options': ['a', 'b']}]
        with self.assertRaisesRegex(ValueError, 'empty-fold'):
            FIT.cross_fit(rows, {'only-row': [0.0, 0.0]}, 'tier', Knn(), LayerApi, fake_fit)

    def test_validity_oof_rows_keep_the_single_invalid_score_shape(self):
        rows = []
        for fold in (0, 1):
            number = 0
            while len([row for row in rows if FIT.fold_for(row['id']) == fold]) < 2:
                row_id = f'validity-{fold}-{number}'
                number += 1
                if FIT.fold_for(row_id) == fold:
                    rows.append({'id': row_id, 'text': row_id, 'gold': 'invalid', 'options': ['invalid']})
        logits = {row['id']: [0.0] for row in rows}
        _recipes, predictions = FIT.cross_fit(rows, logits, 'validity', Knn(), LayerApi, fake_fit)
        self.assertTrue(all(len(scores) == 1 for scores in predictions.values()))
        self.assertEqual(FIT.score_rows(rows, ['invalid'], 'validity', predictions)[0]['scores'].keys(), {'invalid'})

    def test_alpha_is_selected_inside_the_candidate_comparison(self):
        row = {'id': 'wrong-base', 'text': 'synthetic', 'gold': 'b', 'options': ['a', 'b']}

        class Neighbor:
            @staticmethod
            def dist(_text, _width):
                return [0.0, 1.0]

        recipe = FIT.select_recipe([row], {row['id']: [6.0, -6.0]}, 'tier', Neighbor(), LayerApi,
                                   lambda *_args: (1.0, None))
        self.assertEqual(recipe['candidate'], 'H-knn')
        self.assertEqual(recipe['alpha'], 1.0)

    def test_keep_base_is_an_explicit_selection_result(self):
        row = {'id': 'base', 'text': 'synthetic', 'gold': 'a', 'options': ['a', 'b']}
        recipe = FIT.select_recipe([row], {row['id']: [0.0, 0.0]}, 'tier', Knn(), LayerApi,
                                   lambda *_args: (1.0, None))
        self.assertEqual(recipe['candidate'], 'keep-base')

    def test_train_index_excludes_validation_ids(self):
        class Trainer:
            @staticmethod
            def join(prompts, labels):
                label_by_id = {row['id']: row for row in labels}
                return [{**prompt, **label_by_id[prompt['id']]} for prompt in prompts]

            @staticmethod
            def eligible_rows(rows, _task):
                return rows

            @staticmethod
            def build_targets(row, catalog, task, _target):
                return [float(option == row['gold']) for option in catalog]

        prompts = [{'id': 'train', 'text': 'train prompt', 'split': 'train'},
                   {'id': 'validation', 'text': 'validation prompt', 'split': 'validation'}]
        labels = [{'id': 'train', 'gold': 'tier1'}, {'id': 'validation', 'gold': 'tier2'}]
        index = FIT.build_index(prompts, labels, 'tier', ['tier1', 'tier2'], Trainer)
        self.assertEqual(index, [{'text': 'train prompt', 'target': [1.0, 0.0]}])

    def test_load_data_audits_metadata_and_uses_only_training_prompts_for_index(self):
        trainer = FIT.load_module('system_one_fit_layer_test_trainer', FIT.REPO / 'scripts/system-one-train.py')
        catalog = trainer.catalog_for('tier', Path(__file__).resolve().parents[1] / 'benchmarks/fixtures/system-one-holdout.json')
        options = [item['id'] for item in catalog]
        with tempfile.TemporaryDirectory(prefix='system-one-layer-input-') as temporary:
            root = Path(temporary)
            bundle, run = root / 'bundle', root / 'run'
            bundle.mkdir()
            run.mkdir()
            prompts = [{'id': 'train-row', 'text': 'train-only prompt', 'split': 'train'},
                       {'id': 'validation-row', 'text': 'validation-only prompt', 'split': 'validation'}]
            labels = [{'id': 'train-row', 'gold': options[0]}, {'id': 'validation-row', 'gold': options[0]}]
            (bundle / 'prompts.jsonl').write_text(''.join(json.dumps(row) + '\n' for row in prompts), encoding='utf-8')
            (bundle / 'labels.jsonl').write_text(''.join(json.dumps(row) + '\n' for row in labels), encoding='utf-8')
            datasets = {name: trainer.sha256_file(bundle / name) for name in ('prompts.jsonl', 'labels.jsonl')}
            report = {'task': 'tier', 'target': 'label', 'catalog': options, 'datasets': datasets,
                      'counts': {'train': 1, 'validation': 1}, 'config': {'context_tokens': 1024}}
            (run / 'train-report.json').write_text(json.dumps(report), encoding='utf-8')
            checkpoint = {'config': report['config'], 'metadata': {'task': 'tier', 'target': 'label',
                'catalog': options, 'datasets': datasets}}
            (run / 'harness-routing-v1.json').write_text(json.dumps(checkpoint), encoding='utf-8')
            (run / 'val-scores.jsonl').write_text(json.dumps({'id': 'validation-row', 'gold': options[0],
                'scores': {option: 1 / len(options) for option in options}}) + '\n', encoding='utf-8')
            loaded_report, _, _, validation, index = FIT.load_data(bundle, run, 'tier',
                Path(__file__).resolve().parents[1] / 'benchmarks/fixtures/system-one-holdout.json', trainer)
            self.assertEqual(loaded_report, report)
            self.assertEqual([row['id'] for row in validation], ['validation-row'])
            self.assertEqual([row['text'] for row in index], ['train-only prompt'])

            checkpoint['metadata']['datasets']['labels.jsonl'] = '0' * 64
            (run / 'harness-routing-v1.json').write_text(json.dumps(checkpoint), encoding='utf-8')
            with self.assertRaisesRegex(ValueError, 'checkpoint-metadata-mismatch'):
                FIT.load_data(bundle, run, 'tier',
                    Path(__file__).resolve().parents[1] / 'benchmarks/fixtures/system-one-holdout.json', trainer)

    def test_intent_oof_rows_preserve_secondary_positives(self):
        source = [{'id': 'intent-1', 'gold': 'primary', 'secondary': ['secondary']}]
        result = FIT.score_rows(source, ['primary', 'secondary'], 'intent', {'intent-1': [0.8, 0.2]})
        self.assertEqual(result[0]['secondary'], ['secondary'])

    def test_holdout_consumer_loads_and_applies_the_manifest_layer(self):
        with tempfile.TemporaryDirectory(prefix='system-one-layer-score-') as temporary:
            directory = Path(temporary)
            options = ['tier1', 'tier2']
            layer = {'schemaVersion': 1, 'kind': 'echl-h', 'stage': 'tier', 'options': options,
                     'temperature': 1.0, 'bias': None, 'alpha': 1.0, 'k': 1, 'ngrams': [3],
                     'maxChars': 200, 'index': [{'text': 'abc', 'target': [1.0, 0.0]}],
                     'fit': {'candidate': 'H-knn', 'heldOutRows': 2, 'nll': 0.1,
                             'baseNll': 0.5, 'oof': True}}
            layer_path = directory / 'tier.layer.json'
            layer_path.write_text(json.dumps(layer), encoding='utf-8')
            weights = directory / 'tier.safetensors'
            weights.write_bytes(b'weights')
            digest = hashlib.sha256(layer_path.read_bytes()).hexdigest()
            stage = {'weights': 'tier.safetensors', 'config': 'tier.json', 'sha256': '0' * 64,
                     'options': options, 'thresholds': {'tier1': 0.5, 'tier2': 0.5},
                     'layer': 'tier.layer.json', 'layerSha256': digest}
            (directory / 'manifest.json').write_text(json.dumps({'stages': {'tier': stage}}), encoding='utf-8')
            layer_api, loaded = SCORE.layer_for(weights, 'tier', options)
            self.assertEqual(layer_api.apply_layer(loaded, [0.0, 0.0], 'abc'), [1.0, 0.0])


if __name__ == '__main__':
    unittest.main()
