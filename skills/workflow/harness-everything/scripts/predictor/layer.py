"""Shared predictor H-layer scoring primitives (stdlib only)."""
from array import array
from bisect import bisect_left
from collections import Counter
import hashlib
import json
import math
import os
from pathlib import Path

MAX_LAYER_BYTES = 32 * 1024 * 1024
_TOP_KEYS = {'schemaVersion', 'kind', 'stage', 'options', 'temperature', 'bias',
             'alpha', 'k', 'ngrams', 'maxChars', 'index', 'fit'}


def _finite_number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def _positive_int(value):
    return isinstance(value, int) and not isinstance(value, bool) and value > 0


def _format_error():
    raise ValueError('checkpoint-format')


def _width(stage, options):
    if stage not in ('validity', 'intent', 'tier') or not isinstance(options, list) or not options:
        _format_error()
    return 1 if stage == 'validity' else len(options)


def _gram_counts(text, ngrams, max_chars):
    if not isinstance(text, str):
        _format_error()
    # Keep insertion order identical to the experiment: n ascending, then offset ascending.
    counts = Counter()
    padded = ' ' + text.lower()[:max_chars] + ' '
    for n in ngrams:
        for i in range(len(padded) - n + 1):
            counts[padded[i:i + n]] += 1
    return counts


def _norm(counts):
    return math.sqrt(sum(value * value for value in counts.values())) or 1.0


def grams(text, ngrams=(3, 4, 5), max_chars=2000):
    """Return experiment-order L2-normalized character gram counts."""
    counts = _gram_counts(text, ngrams, max_chars)
    norm = _norm(counts)
    return {gram: value / norm for gram, value in counts.items()}


class KnnIndex:
    """Inverted gram index in packed arrays. One Python object for each of the millions of weights took about 900 MB."""

    def __init__(self, rows, stage, k=15, ngrams=(3, 4, 5), max_chars=2000):
        self.stage, self.k = stage, k
        self.ngrams, self.max_chars = tuple(ngrams), max_chars
        # Scoring needs only the labels; the texts are free to go once they are counted.
        self.targets = [row['target'] for row in rows]
        self._codes, self._bits = self._alphabet(rows)
        # A gram is one number: the codes of its characters side by side. More than 64 bits stay whole Python numbers.
        packed = self._bits * max(self.ngrams, default=0) <= 64
        row_type = 'H' if len(rows) <= 0xffff else 'I'
        count_type = 'H' if (self.max_chars + 2) * len(self.ngrams) <= 0xffff else 'I'
        # Sorting the millions of postings themselves left about 150 MB of dead numbers behind, so only the
        # different grams are sorted, and each posting is then put in its place.
        slots, sizes = {}, array('I')
        posting_slots, row_ids, counts, self._norms = array('I'), array(row_type), array(count_type), array('d')
        for row_id, row in enumerate(rows):
            vector = _gram_counts(row['text'], self.ngrams, self.max_chars)
            self._norms.append(_norm(vector))
            for gram, count in vector.items():
                slot = slots.setdefault(self._key(gram), len(slots))
                if slot == len(sizes):
                    sizes.append(0)
                sizes[slot] += 1
                posting_slots.append(slot)
                row_ids.append(row_id)
                counts.append(count)
        self._keys, self._starts = array('Q') if packed else [], array('I')
        places, position = array('I', bytes(4 * len(sizes))), 0
        for key in sorted(slots):
            self._keys.append(key)
            self._starts.append(position)
            places[slots[key]] = position
            position += sizes[slots[key]]
        self._starts.append(position)
        del slots
        # Postings go in by row, so the rows of a gram keep their order, which decides ties.
        self._row_ids = array(row_type, bytes(row_ids.itemsize * position))
        self._counts = array(count_type, bytes(counts.itemsize * position))
        for slot, row_id, count in zip(posting_slots, row_ids, counts):
            place = places[slot]
            places[slot] = place + 1
            self._row_ids[place] = row_id
            self._counts[place] = count

    def _alphabet(self, rows):
        characters = {' '}
        for row in rows:
            characters.update(row['text'].lower()[:self.max_chars])
        return {character: code for code, character in enumerate(sorted(characters), 1)}, len(characters).bit_length()

    def _key(self, gram):
        key = 0
        for character in gram:
            code = self._codes.get(character)
            if code is None:
                return None
            key = key << self._bits | code
        return key

    def _similarities(self, text):
        scores = Counter()
        for gram, weight in grams(text, self.ngrams, self.max_chars).items():
            key = self._key(gram)
            if key is None:
                continue
            at = bisect_left(self._keys, key)
            if at == len(self._keys) or self._keys[at] != key:
                continue
            for i in range(self._starts[at], self._starts[at + 1]):
                row_id = self._row_ids[i]
                scores[row_id] += weight * (self._counts[i] / self._norms[row_id])
        return scores

    def maxsim(self, text):
        scores = self._similarities(text)
        return max(scores.values()) if scores else 0.0

    def dist(self, text, width):
        if not _positive_int(width):
            _format_error()
        result = [0.0] * width
        for row_id, similarity in self._similarities(text).most_common(self.k):
            target = self.targets[row_id]
            vector = [1 - target[0], target[0]] if self.stage == 'validity' else target
            total = sum(vector) or 1.0
            for i in range(width):
                result[i] += similarity * vector[i] / total
        total = sum(result)
        return [value / total for value in result] if total else [1 / width] * width


def transform(logits, stage, temperature=1.0, bias=None):
    """Scale raw model logits and reproduce ECHL probabilities."""
    if stage not in ('validity', 'intent', 'tier') or not logits or any(not _finite_number(v) for v in logits):
        _format_error()
    if not _finite_number(temperature) or temperature <= 0 or (
            bias is not None and (not isinstance(bias, list) or len(bias) != len(logits)
                                  or any(not _finite_number(v) for v in bias))):
        _format_error()
    values = []
    for i, value in enumerate(logits):
        z = value / temperature + (bias[i] if bias is not None else 0.0)
        p = 1 / (1 + math.exp(-z)) if z >= 0 else math.exp(z) / (1 + math.exp(z))
        values.append(p)
    if stage == 'validity':
        if len(values) != 1:
            _format_error()
        return [1 - values[0], values[0]]
    total = max(sum(values), 1e-9)
    return [value / total for value in values]


def blend(q, d, alpha):
    if not _finite_number(alpha) or not 0 <= alpha <= 1 or len(q) != len(d):
        _format_error()
    return [(1 - alpha) * base + alpha * neighbor for base, neighbor in zip(q, d)]


def _validate_layer(layer, stage, options):
    width = _width(stage, options)
    if (not isinstance(layer, dict) or set(layer) != _TOP_KEYS
            or not isinstance(layer.get('schemaVersion'), int) or isinstance(layer['schemaVersion'], bool)
            or layer['schemaVersion'] != 1 or layer.get('kind') != 'echl-h'
            or layer.get('stage') != stage or layer.get('options') != options
            or not _finite_number(layer.get('temperature')) or layer['temperature'] <= 0
            or not _finite_number(layer.get('alpha')) or not 0 <= layer['alpha'] <= 1
            or not _positive_int(layer.get('k')) or not isinstance(layer.get('ngrams'), list)
            or not layer['ngrams'] or any(not _positive_int(n) for n in layer['ngrams'])
            or not _positive_int(layer.get('maxChars')) or not isinstance(layer.get('index'), list)
            or not isinstance(layer.get('fit'), dict)):
        _format_error()
    fit = layer['fit']
    legacy_fit_keys = {'candidate', 'heldOutRows', 'nll', 'baseNll', 'oof'}
    evidence_keys = {'fitNll', 'fitNllSource', 'baseFitNll', 'baseFitNllSource', 'oofNll', 'oofNllSource'}
    if (set(fit) not in (legacy_fit_keys, legacy_fit_keys | evidence_keys)
            or not isinstance(fit['candidate'], str) or not fit['candidate']
            or not _positive_int(fit['heldOutRows']) or not _finite_number(fit['nll'])
            or not _finite_number(fit['baseNll']) or not isinstance(fit['oof'], bool)):
        _format_error()
    if evidence_keys.issubset(fit) and (
            not _finite_number(fit['fitNll']) or fit['fitNll'] != fit['nll']
            or fit['fitNllSource'] != 'full-validation-recipe-selection'
            or not _finite_number(fit['baseFitNll']) or fit['baseFitNll'] != fit['baseNll']
            or fit['baseFitNllSource'] != 'full-validation-base-scores'
            or not _finite_number(fit['oofNll'])
            or fit['oofNllSource'] != 'two-fold-cross-fit-validation'):
        _format_error()
    bias = layer.get('bias')
    if bias is not None and (not isinstance(bias, list) or len(bias) != width
                             or any(not _finite_number(value) for value in bias)):
        _format_error()
    for row in layer['index']:
        if (not isinstance(row, dict) or set(row) != {'text', 'target'}
                or not isinstance(row['text'], str) or not isinstance(row['target'], list)
                or len(row['target']) != width or any(not _finite_number(value) for value in row['target'])):
            _format_error()
    if layer['alpha'] > 0 and not layer['index']:
        # An empty index is harmless; the reference returns a uniform neighbor distribution.
        pass
    return layer


def load_layer(path, expected_sha256, stage, options):
    file = Path(path)
    try:
        with file.open('rb') as handle:
            if os.fstat(handle.fileno()).st_size > MAX_LAYER_BYTES:
                _format_error()
            raw = handle.read(MAX_LAYER_BYTES + 1)
        if len(raw) > MAX_LAYER_BYTES:
            _format_error()
    except (OSError, ValueError):
        _format_error()
    if hashlib.sha256(raw).hexdigest() != expected_sha256:
        raise ValueError('artifact-hash')
    try:
        layer = json.loads(raw.decode('utf-8'))
    except (UnicodeDecodeError, json.JSONDecodeError):
        _format_error()
    del raw
    layer = _validate_layer(layer, stage, options)
    if layer['alpha'] > 0:  # index at load time (resident startup), never inside a request deadline
        layer['_knn'] = KnnIndex(layer['index'], stage, layer['k'], layer['ngrams'], layer['maxChars'])
        layer['index'] = None  # its texts are about as large as the index itself
    return layer


def apply_layer(layer, logits, text):
    stage = layer['stage']
    expected_width = 1 if stage == 'validity' else len(layer['options'])
    if len(logits) != expected_width:
        _format_error()
    q = transform(logits, stage, layer['temperature'], layer['bias'])
    if layer['alpha'] > 0:
        # Build the inverted index once per loaded layer; rebuilding it per request costs ~1 s on a 2,000-row index.
        index = layer.get('_knn')
        if index is None:
            index = layer['_knn'] = KnnIndex(layer['index'], stage, layer['k'], layer['ngrams'], layer['maxChars'])
        q = blend(q, index.dist(text, len(q)), layer['alpha'])
    return [q[1]] if stage == 'validity' else q
