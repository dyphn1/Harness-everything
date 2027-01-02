// Refs #604
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { skillDirOf } = require('./lib/skill-paths');

const ROOT = path.resolve(__dirname, '..');
const SKILL = skillDirOf('harness-everything');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-skill-only-'));
const onlyRow = process.env.HARNESS_604_ROW;

function runNode(script, args, cwd) {
  return spawnSync(process.execPath, [script, ...args], {
    cwd,
    encoding: 'utf8',
    timeout: 30000,
    env: { ...process.env, HARNESS_ROLE: '' },
  });
}

function copySkill(destination) {
  fs.cpSync(SKILL, destination, { recursive: true });
}

function parseReport(result, label) {
  assert.equal(result.error, undefined, `${label}: ${result.error?.message || ''}`);
  assert.ok(result.stdout, `${label}: expected JSON stdout; stderr=${result.stderr}`);
  try {
    return JSON.parse(result.stdout);
  } catch (error) {
    assert.fail(`${label}: expected JSON, got exit=${result.status}\n${result.stdout}\n${result.stderr}\n${error.message}`);
  }
}

try {
  // Row 1: positive control. The router's core stays entirely inside the skill.
  if (!onlyRow || onlyRow === '1') {
    const skill = path.join(temp, 'positive', 'harness-everything');
    copySkill(skill);
    const router = path.join(skill, 'scripts', 'prompt-route.js');
    const result = runNode(router, ['fix a bug'], temp);
    assert.equal(result.status, 0, `row 1: ${result.stdout}\n${result.stderr}`);
    assert.match(result.stdout, /RECOMMENDED TIER|ROUTER WORKFLOW PLAN/);
    console.log('PASS row 1: standalone prompt-route exits 0');
  }

  // Rows 2 and 3: the bundled contract works, and its documented absence degrades cleanly.
  if (!onlyRow || onlyRow === '2' || onlyRow === '3') {
    const skill = path.join(temp, 'verify', 'harness-everything');
    copySkill(skill);
    const gate = path.join(skill, 'scripts', 'project-verify.js');
    let result;
    let report;
    if (!onlyRow || onlyRow === '2') {
      result = runNode(gate, ['--json'], temp);
      report = parseReport(result, 'row 2');
      assert.equal(result.status, 0, `row 2: ${result.stderr}`);
      assert.equal(report.status, 'UNCHECKED_NO_CHECKS', `row 2: ${JSON.stringify(report)}`);
      console.log('PASS row 2: standalone project-verify emits valid JSON with bundled contract');
    }

    if (!onlyRow || onlyRow === '3') {
      const bundled = path.join(skill, 'scripts', 'lib', 'verification-contract.js');
      fs.mkdirSync(path.dirname(bundled), { recursive: true });
      fs.copyFileSync(path.join(ROOT, 'scripts', 'lib', 'verification-contract.js'), bundled);
      fs.rmSync(bundled);
      result = runNode(gate, ['--json'], temp);
      report = parseReport(result, 'row 3');
      assert.equal(result.status, 0, `row 3: ${result.stderr}`);
      assert.match(report.status, /^UNCHECKED_/);
      assert.match(report.reason, /runtime.*missing|missing.*runtime/i);
      assert.equal(result.stderr, '', 'row 3 must not emit a stack trace');
      console.log('PASS row 3: missing contract returns documented UNCHECKED JSON');
    }
  }

  // Row 4: repository checkout, Claude plugin, and Codex plugin layouts keep working.
  if (!onlyRow || onlyRow === '4') {
    const checkout = path.join(temp, 'layout-control');
    fs.mkdirSync(checkout, { recursive: true });
    fs.mkdirSync(path.join(checkout, '.harness'), { recursive: true });
    fs.writeFileSync(path.join(checkout, '.harness', 'verify.json'), JSON.stringify({
      version: 1,
      checks: [{ id: 'layout-control', run: 'node -e "process.exit(0)"', cwd: '.', timeoutSec: 10 }],
    }));

    const sourceRoot = checkout;
    fs.writeFileSync(path.join(sourceRoot, 'package.json'), JSON.stringify({ name: 'harness-everything' }));
    fs.mkdirSync(path.join(sourceRoot, '.claude-plugin'), { recursive: true });
    fs.writeFileSync(path.join(sourceRoot, '.claude-plugin', 'plugin.json'), JSON.stringify({ name: 'harness-everything' }));
    assert.ok(fs.existsSync(path.join(sourceRoot, 'package.json')), 'source checkout marker must be at the checkout root');
    assert.ok(fs.existsSync(path.join(sourceRoot, '.claude-plugin', 'plugin.json')), 'Claude plugin marker must be at the checkout root');

    const claudeRoot = path.join(checkout, '.claude', 'plugins', 'harness-everything');
    const claudeSkill = path.join(claudeRoot, 'skills', 'harness-everything');
    const codexRoot = path.join(checkout, 'plugins', 'harness-everything');
    fs.cpSync(path.join(ROOT, 'plugins', 'harness-everything'), codexRoot, { recursive: true });

    const layouts = [
      { name: 'source checkout', root: sourceRoot, skill: path.join(sourceRoot, 'skills', 'workflow', 'harness-everything'), flat: false },
      { name: 'Claude flat package', root: claudeRoot, skill: claudeSkill, flat: true },
      { name: 'generated Codex package', root: codexRoot, skill: path.join(codexRoot, 'skills', 'harness-everything'), flat: true },
    ];
    copySkill(layouts[0].skill);
    fs.mkdirSync(claudeRoot, { recursive: true });
    fs.writeFileSync(path.join(claudeRoot, 'plugin.json'), JSON.stringify({ name: 'harness-everything' }));
    assert.ok(fs.existsSync(path.join(claudeRoot, 'plugin.json')), 'Claude flat package marker must be at its package root');
    copySkill(claudeSkill);

    for (const layout of layouts) {
      const { name, root: pluginRoot, skill, flat } = layout;
      assert.ok(fs.existsSync(path.join(skill, 'SKILL.md')), `${name}: owning SKILL.md must exist in the selected root`);
      if (flat) assert.ok(fs.existsSync(path.join(pluginRoot, 'plugin.json')), `${name}: flat package marker must exist at its root`);
      const externalLibrary = path.join(pluginRoot, 'scripts', 'lib');
      fs.mkdirSync(externalLibrary, { recursive: true });
      if (!fs.existsSync(path.join(externalLibrary, 'verification-contract.js'))) {
        fs.copyFileSync(
          path.join(ROOT, 'scripts', 'lib', 'verification-contract.js'),
          path.join(externalLibrary, 'verification-contract.js'),
        );
      }
      // Exercise the pre-bundle relative fallback in the plugin-layout legs.
      if (flat) fs.rmSync(path.join(skill, 'scripts', 'lib', 'verification-contract.js'), { force: true });
      const result = runNode(path.join(skill, 'scripts', 'project-verify.js'), ['--json'], checkout);
      const report = parseReport(result, `row 4 ${name}`);
      assert.equal(result.status, 0, `row 4 ${name}: ${result.stderr}`);
      assert.equal(report.status, 'PASSED', `row 4 ${name}: ${JSON.stringify(report)}`);
    }
    console.log('PASS row 4: source, Claude, and generated Codex package layouts pass');
  }

  // Row 5: handoff-input resolves the generated sibling helper in a copied skill.
  if (!onlyRow || onlyRow === '5') {
    const skill = path.join(temp, 'handoff', 'harness-everything');
    copySkill(skill);
    const scripts = path.join(skill, 'scripts');
    const file = path.join(temp, 'handoff', 'task.md');
    fs.writeFileSync(file, '---\nharness-handoff: 1\nkind: implement\ntitle: copied\nsummary: works alone\n---\nbody\n');
    const { prepareHandoffInput } = require(path.join(scripts, 'predictor', 'handoff-input.js'));
    const result = prepareHandoffInput('Read task.md', path.dirname(file));
    assert.equal(result.handoffFiles, 1);
    assert.match(result.input, /title=copied summary=works alone/);
    console.log('PASS row 5: standalone handoff-input uses bundled handoff-write');
  }

  // Row 6: a changed generated helper is rejected by the same parity predicate used by consistency.
  if (!onlyRow || onlyRow === '6') {
    const { generatedCopyMatches } = require('../scripts/lib/generated-copy-parity');
    const source = path.join(temp, 'source.js');
    const generated = path.join(temp, 'generated.js');
    fs.writeFileSync(source, 'canonical\n');
    fs.writeFileSync(generated, 'canonical\n');
    assert.equal(generatedCopyMatches(source, generated), true);
    fs.writeFileSync(generated, 'mutated\n');
    assert.equal(generatedCopyMatches(source, generated), false, 'mutated generated copy must fail parity');
    const consistencyScript = path.join(ROOT, 'ci', 'consistency-check.js');
    const guards = [
      { file: path.join(SKILL, 'scripts', 'lib', 'verification-contract.js'), name: 'harness-everything: bundled verification contract matches canonical source' },
      { file: path.join(SKILL, 'scripts', 'handoff-write.js'), name: 'harness-everything: bundled handoff-write reader matches canonical source' },
    ];
    const escape = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const clean = () => {
      const run = runNode(consistencyScript, [], ROOT);
      assert.equal(run.status, 0, `clean consistency must pass: ${run.stdout}\n${run.stderr}`);
      for (const guard of guards) assert.match(run.stdout, new RegExp(`✅ ${escape(guard.name)}`));
    };
    clean();
    for (const guard of guards) {
      const original = fs.readFileSync(guard.file);
      try {
        fs.writeFileSync(guard.file, Buffer.concat([original, Buffer.from('\n// mutation control\n')]));
        const run = runNode(consistencyScript, [], ROOT);
        assert.notEqual(run.status, 0, `consistency must reject a changed ${path.basename(guard.file)}`);
        assert.match(run.stderr, new RegExp(`❌ ${escape(guard.name)}`));
        for (const other of guards.filter(item => item !== guard)) assert.doesNotMatch(run.stderr, new RegExp(`❌ ${escape(other.name)}`));
      } finally {
        fs.writeFileSync(guard.file, original);
      }
    }
    clean();
    console.log('PASS row 6: consistency parity control detects a mutated generated copy');
  }
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}
