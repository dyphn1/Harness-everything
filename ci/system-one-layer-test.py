import hashlib
import importlib.util
import json
import math
import tempfile
import sys
import subprocess
import unittest
from pathlib import Path

sys.dont_write_bytecode = True
ROOT = Path(__file__).resolve().parents[1]
PATH_HELPER = ROOT / 'scripts' / 'system-one-skill-path.js'
MODULE = Path(subprocess.check_output(['node', str(PATH_HELPER), 'scripts/system-one/layer.py'], text=True).strip())
spec = importlib.util.spec_from_file_location('system_one_layer', MODULE)
layer = importlib.util.module_from_spec(spec)
spec.loader.exec_module(layer)


class LayerTest(unittest.TestCase):
    def valid(self, stage='tier', options=None, **changes):
        options = options or (['invalid'] if stage == 'validity' else ['a', 'b'])
        return {
            'schemaVersion': 1, 'kind': 'echl-h', 'stage': stage, 'options': options,
            'temperature': 1.0, 'bias': None, 'alpha': 0.0, 'k': 15,
            'ngrams': [3, 4, 5], 'maxChars': 2000, 'index': [],
            'fit': {'candidate': 'H-temp', 'heldOutRows': 1, 'nll': 0.1, 'baseNll': 0.2, 'oof': True},
            **changes,
        }

    def test_legacy_transform_and_validity_shapes(self):
        logits = [0.25, -0.5, 1.0]
        raw = [1 / (1 + math.exp(-value)) for value in logits]
        for actual, expected in zip(layer.transform(logits, 'intent'), [value / sum(raw) for value in raw]):
            self.assertAlmostEqual(actual, expected, places=15)
        p = 1 / (1 + math.exp(-0.25))
        self.assertEqual(layer.transform([0.25], 'validity'), [1 - p, p])
        self.assertEqual(layer.apply_layer(self.valid(options=['a', 'b', 'c']), logits, 'ignored'),
                         layer.transform(logits, 'tier'))

    def test_tie_order_matches_experiment_counter_first_encounter(self):
        index = layer.KnnIndex([
            {'text': 'abc', 'target': [1, 0]}, {'text': 'xyz', 'target': [0, 1]},
        ], 'tier', k=1)
        # For xyz abc, xyz grams are encountered first and select row 1 on the tie.
        self.assertEqual(index.dist('xyz abc', 2), [0.0, 1.0])
        control = layer.KnnIndex([
            {'text': 'xyz', 'target': [1, 0]}, {'text': 'abc', 'target': [0, 1]},
        ], 'tier', k=1)
        self.assertEqual(control.dist('xyz abc', 2), [1.0, 0.0])

    def test_apply_matches_temperature_bias_and_neighbor_blend(self):
        data = self.valid(alpha=0.6, k=1, ngrams=[3], maxChars=2000,
                          index=[{'text': 'small change', 'target': [0, 1]}])
        logits = [0.0, 0.0]
        result = layer.apply_layer(data, logits, 'small change')
        self.assertEqual(result, [0.2, 0.8])
        self.assertEqual(layer.apply_layer({**data, 'alpha': 0.0}, logits, 'small change'), [0.5, 0.5])

    def test_intent_soft_targets_and_temperature_bias_match_shared_transform(self):
        data = self.valid(stage='intent', temperature=2.0, bias=[math.log(3), 0.0],
                          alpha=1.0, index=[{'text': 'multi label', 'target': [0.25, 0.75]}])
        for actual, expected in zip(layer.apply_layer(data, [0.0, 0.0], 'multi label'), [0.25, 0.75]):
            self.assertAlmostEqual(actual, expected)
        fitted = layer.transform([0.0, 0.0], 'intent', 2.0, [math.log(3), 0.0])
        self.assertAlmostEqual(fitted[0], 0.6)
        self.assertAlmostEqual(fitted[1], 0.4)
        self.assertEqual(layer.apply_layer({**data, 'alpha': 0.0, 'index': []}, [0, 0], 'multi label'),
                         fitted)

    def test_validity_neighbors_convert_binary_target_to_two_classes(self):
        data = self.valid('validity', alpha=1.0, index=[{'text': 'bad request', 'target': [0.8]}])
        self.assertEqual(layer.apply_layer(data, [0.0], 'bad request'), [0.8])

    def test_load_builds_the_knn_index_once_and_requests_reuse_it(self):
        index = [{'text': 'fix the login test', 'target': [1.0, 0.0]}, {'text': 'plan the release', 'target': [0.0, 1.0]}]
        with tempfile.TemporaryDirectory() as temp:
            file = Path(temp) / 'tier.layer.json'
            payload = json.dumps(self.valid(alpha=0.5, index=index)).encode()
            file.write_bytes(payload)
            loaded = layer.load_layer(file, hashlib.sha256(payload).hexdigest(), 'tier', ['a', 'b'])
        built = loaded['_knn']
        reference = layer.apply_layer(dict(self.valid(alpha=0.5, index=index)), [0.2, -0.1], 'fix the login')
        self.assertEqual(layer.apply_layer(loaded, [0.2, -0.1], 'fix the login'), reference)
        self.assertIs(loaded['_knn'], built)

    def test_load_checks_hash_then_schema_and_stage_option_order(self):
        with tempfile.TemporaryDirectory() as temp:
            file = Path(temp) / 'tier.layer.json'
            payload = json.dumps(self.valid()).encode()
            file.write_bytes(payload)
            digest = hashlib.sha256(payload).hexdigest()
            self.assertEqual(layer.load_layer(file, digest, 'tier', ['a', 'b'])['stage'], 'tier')
            with self.assertRaisesRegex(ValueError, 'artifact-hash'):
                layer.load_layer(file, '0' * 64, 'tier', ['a', 'b'])
            with self.assertRaisesRegex(ValueError, 'checkpoint-format'):
                layer.load_layer(file, digest, 'intent', ['a', 'b'])
            with self.assertRaisesRegex(ValueError, 'checkpoint-format'):
                layer.load_layer(file, digest, 'tier', ['b', 'a'])

    def test_rejects_nonfinite_values_and_malformed_pairs(self):
        for changes in (
            {'temperature': float('nan')}, {'temperature': 0}, {'alpha': float('inf')},
            {'bias': [float('nan'), 0]}, {'index': [{'text': 'x', 'target': [0, float('nan')]}]},
            {'k': True}, {'ngrams': [0]}, {'maxChars': True},
        ):
            with self.subTest(changes=changes), tempfile.TemporaryDirectory() as temp:
                file = Path(temp) / 'layer.json'
                raw = json.dumps(self.valid(**changes)).encode()
                file.write_bytes(raw)
                with self.assertRaisesRegex(ValueError, 'checkpoint-format'):
                    layer.load_layer(file, hashlib.sha256(raw).hexdigest(), 'tier', ['a', 'b'])

    def test_file_size_limit_is_checked_before_read(self):
        with tempfile.TemporaryDirectory() as temp:
            file = Path(temp) / 'large.layer.json'
            with file.open('wb') as handle:
                handle.truncate(32 * 1024 * 1024 + 1)
            with self.assertRaisesRegex(ValueError, 'checkpoint-format'):
                layer.load_layer(file, '0' * 64, 'tier', ['a', 'b'])


if __name__ == '__main__':
    unittest.main()
