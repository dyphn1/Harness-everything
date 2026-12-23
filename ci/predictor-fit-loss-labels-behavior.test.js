// Refs #571
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const { layerFitEvidence } = require('../scripts/predictor-curves-build');
const { fitEvidenceMatches } = require('../scripts/predictor-cycle/evaluate');

const ROOT = path.resolve(__dirname, '..');

test('fit selection NLL and OOF NLL retain distinct sources through the layer consumer', () => {
  const program = String.raw`
import importlib.util, json, pathlib
root = pathlib.Path(${JSON.stringify(ROOT)})
def load(name, file):
    spec = importlib.util.spec_from_file_location(name, file)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module
fit = load('fit', root / 'scripts/predictor-layer-fit.py')
layer = load('layer', root / 'skills/workflow/harness-everything/scripts/predictor/layer.py')
rows = []
for fold, target in ((0, [1.0,0.0]), (1, [0.0,1.0])):
    number = 0
    while len([row for row in rows if fit.fold_for(row['id']) == fold]) < 2:
        row_id = f'fold-{fold}-{number}'
        number += 1
        if fit.fold_for(row_id) == fold:
            rows.append({'id':row_id,'text':row_id,'_targets':target})
logits = {row['id']:[0.0,0.0] for row in rows}
class Knn:
    @staticmethod
    def dist(_text, width): return [1 / width] * width
def fit_parameters(training, _logits, _task, use_bias):
    if not use_bias: return 1.0, None
    first = sum(row['_targets'][0] > 0 for row in training)
    return 1.0, ([2.0,-2.0] if first >= len(training) - first else [-2.0,2.0])
layer_api = fit.load_layer_api()
selected = fit.select_recipe(rows, logits, 'tier', Knn(), layer_api, fit_parameters)
_recipes, oof = fit.cross_fit(rows, logits, 'tier', Knn(), layer_api, fit_parameters)
evidence = fit.nll_evidence(selected, rows, oof, 'tier')
artifact = {'schemaVersion':1,'kind':'echl-h','stage':'tier','options':['a','b'],
  'temperature':selected['temperature'],'bias':selected['bias'],'alpha':selected['alpha'],'k':1,'ngrams':[3],'maxChars':20,
  'index':[],'fit':{'candidate':selected['candidate'],'heldOutRows':len(rows),'nll':selected['nll'],
  'baseNll':selected['baseNll'],'oof':True, **evidence}}
layer._validate_layer(artifact, 'tier', ['a','b'])
print(json.dumps({'evidence':evidence,'legacyNll':artifact['fit']['nll']}))
`;
  const child = spawnSync(process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3'),
    ['-B', '-c', program], { cwd: ROOT, encoding: 'utf8', env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } });
  assert.equal(child.status, 0, child.stderr || child.stdout);
  const result = JSON.parse(child.stdout);
  assert.equal(result.legacyNll, result.evidence.fitNll);
  assert.ok(Number.isFinite(result.evidence.fitNll));
  assert.ok(Number.isFinite(result.evidence.oofNll));
  assert.notEqual(result.evidence.fitNll, result.evidence.oofNll);
  assert.equal(result.evidence.fitNllSource, 'full-validation-recipe-selection');
  assert.equal(result.evidence.oofNllSource, 'two-fold-cross-fit-validation');
  assert.equal(fitEvidenceMatches(result.evidence, result.evidence), true);
  assert.equal(fitEvidenceMatches(result.evidence, { ...result.evidence, oofNll: 9 }), false);
  assert.equal(fitEvidenceMatches({}, { selectedNll: 0.2 }), true);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'system-one-571-fit-evidence-'));
  try {
    fs.writeFileSync(path.join(dir, 'tier-layer.json'), JSON.stringify({ fit: {
      ...result.evidence, nll: result.legacyNll, baseNll: 0.8,
    } }));
    const report = layerFitEvidence({ stages: { tier: { layer: 'tier-layer.json' } } }, dir);
    assert.deepEqual(report.tier.fitNll, { value: result.evidence.fitNll, source: 'full-validation-recipe-selection' });
    assert.deepEqual(report.tier.oofNll, { value: result.evidence.oofNll, source: 'two-fold-cross-fit-validation' });
    assert.deepEqual(report.tier.baseFitNll, { value: result.evidence.baseFitNll, source: 'full-validation-base-scores' });
    assert.notEqual(report.tier.fitNll.value, report.tier.oofNll.value);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
