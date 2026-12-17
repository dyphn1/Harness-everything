'use strict';

// Pitfall museum (move 8). Every past pitfall becomes a replay case that runs forever in CI.
// A case is a recorded (or synthetic) run plus what the controller must conclude from it. Cases
// here are synthetic reproductions: real runs stay in the private data repo (floor 3).

const fs = require('fs');
const path = require('path');
const { assertValid } = require('../core/schema');
const { validateEvent } = require('../recorder/event');
const { loadSpec } = require('../sop/spec');
const { replay } = require('../replay');

const CASE_DIR = path.join(__dirname, 'cases');

function loadCases(dir = CASE_DIR) {
  return fs.readdirSync(dir).filter(file => file.endsWith('.json')).sort().map(file => {
    const testCase = assertValid('replay-case', JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')));
    testCase.events.forEach((event, index) => {
      const result = validateEvent(event);
      if (!result.ok) throw new Error(`${file} event ${index}: ${result.errors.join('; ')}`);
    });
    return testCase;
  });
}

function runCase(testCase) {
  const result = replay(testCase.events, loadSpec(testCase.sop));
  const failures = [];
  const expect = testCase.expect;
  if ('active' in expect && result.state.current !== expect.active) failures.push(`active: expected ${expect.active}, got ${result.state.current}`);
  if ('terminal' in expect && result.state.terminal !== expect.terminal) failures.push(`terminal: expected ${expect.terminal}, got ${result.state.terminal}`);
  if ('next' in expect && result.next.action !== expect.next) failures.push(`next: expected ${expect.next}, got ${result.next.action}`);
  if ('divergences' in expect && result.divergences.length !== expect.divergences) failures.push(`divergences: expected ${expect.divergences}, got ${result.divergences.length} (${result.divergences.map(item => item.type).join(', ')})`);
  for (const type of expect.divergenceTypes || []) {
    if (!result.divergences.some(item => item.type === type)) failures.push(`divergence ${type}: expected, not found (${result.divergences.map(item => item.type).join(', ') || 'none'})`);
  }
  for (const [stepId, status] of Object.entries(expect.stepStatus || {})) {
    const step = result.state.steps.find(item => item.id === stepId);
    if (!step || step.status !== status) failures.push(`step ${stepId}: expected ${status}, got ${step ? step.status : 'missing'}`);
  }
  return { id: testCase.id, ok: failures.length === 0, failures, divergences: result.divergences };
}

function runMuseum(dir = CASE_DIR) {
  return loadCases(dir).map(runCase);
}

module.exports = { CASE_DIR, loadCases, runCase, runMuseum };
