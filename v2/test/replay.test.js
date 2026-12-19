'use strict';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { validate, match } = require('../lib/experience');

const REPO_ROOT = path.resolve(__dirname, '..', '..');
const EXP_DIR = path.join(REPO_ROOT, '.harness', 'experiences');
// Machine-scope seeds (installed into ~/.harness/experiences on a real machine) are replayed here as fixtures.
const MACHINE_DIR = path.join(__dirname, 'replay', 'machine');
const CASES_PATH = path.join(__dirname, 'replay', 'cases.json');

function loadRepoExperiences() {
  const files = [EXP_DIR, MACHINE_DIR].filter((dir) => fs.existsSync(dir)).flatMap((dir) => fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => path.join(dir, f)));
  return files.map((full) => {
    const file = path.basename(full);
    const entry = JSON.parse(fs.readFileSync(full, 'utf8'));
    return { file, full, basename: path.basename(file, '.json'), entry };
  });
}

describe('v2 experience replay corpus', () => {
  let prevHarnessHome;
  let tmpHome;

  before(() => {
    prevHarnessHome = process.env.HARNESS_HOME;
    tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-v2-replay-'));
    process.env.HARNESS_HOME = tmpHome;
  });

  after(() => {
    if (prevHarnessHome === undefined) {
      delete process.env.HARNESS_HOME;
    } else {
      process.env.HARNESS_HOME = prevHarnessHome;
    }
    if (tmpHome) {
      fs.rmSync(tmpHome, { recursive: true, force: true });
    }
  });

  it('validates every repo-scope experience file in .harness/experiences/', () => {
    const loaded = loadRepoExperiences();
    assert.ok(loaded.length >= 6, `expected >= 6 repo experiences, got ${loaded.length}`);

    for (const { file, full, basename, entry } of loaded) {
      assert.equal(entry.id, basename, `${file}: id must match filename basename`);
      assert.equal(entry.scope, full.startsWith(MACHINE_DIR) ? 'machine' : 'repo', `${file}: scope must match its store`);
      assert.equal(entry.status, 'active', `${file}: status must be "active"`);
      const errs = validate(entry);
      assert.deepEqual(errs, [], `${file}: validation errors: ${errs.join('; ')}`);
    }
  });

  it('meets precision >= 0.90, false-send rate < 0.05, and covers every repo entry', () => {
    const loaded = loadRepoExperiences();
    const exps = loaded.map((item) => item.entry);
    const cases = JSON.parse(fs.readFileSync(CASES_PATH, 'utf8'));

    assert.ok(cases.length >= 24, `expected >= 24 replay cases, got ${cases.length}`);

    const hitCounts = new Map(exps.map((e) => [e.id, 0]));
    let totalDelivered = 0;
    let totalTruePositives = 0;
    let totalFalseSends = 0;
    const misses = [];

    for (const c of cases) {
      const matched = match(exps, c.event);
      const deliveredIds = matched.map((e) => e.id);
      const expectSet = new Set(c.expect);
      const deliveredSet = new Set(deliveredIds);

      for (const id of deliveredIds) {
        totalDelivered += 1;
        if (expectSet.has(id)) {
          totalTruePositives += 1;
          hitCounts.set(id, (hitCounts.get(id) || 0) + 1);
        } else {
          totalFalseSends += 1;
        }
      }

      const falseSentIds = deliveredIds.filter((id) => !expectSet.has(id));
      const missedIds = c.expect.filter((id) => !deliveredSet.has(id));
      if (falseSentIds.length > 0 || missedIds.length > 0) {
        misses.push({
          caseId: c.id,
          expected: c.expect,
          delivered: deliveredIds,
          missed: missedIds,
          falseSent: falseSentIds,
        });
      }
    }

    if (misses.length > 0) {
      for (const m of misses) {
        console.error(
          `[replay miss] ${m.caseId}: expected=${JSON.stringify(m.expected)} delivered=${JSON.stringify(m.delivered)}`
        );
      }
    }

    const precision = totalDelivered === 0 ? 0 : totalTruePositives / totalDelivered;
    const falseSendRate = totalFalseSends / cases.length;

    assert.ok(totalTruePositives > 0, 'expected at least one true positive delivery');
    assert.ok(
      precision >= 0.9,
      `precision ${precision.toFixed(4)} < 0.90 (TP=${totalTruePositives}, delivered=${totalDelivered})`
    );
    assert.ok(
      falseSendRate < 0.05,
      `false-send rate ${falseSendRate.toFixed(4)} >= 0.05 (falseSends=${totalFalseSends}, cases=${cases.length})`
    );

    const unhit = [...hitCounts.entries()].filter(([, count]) => count === 0).map(([id]) => id);
    assert.deepEqual(unhit, [], `every repo entry must be hit by >= 1 case; unhit: ${unhit.join(', ')}`);
  });
});
