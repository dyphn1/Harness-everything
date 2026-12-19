'use strict';

// Facts that close the red team's four blind spots (decision 76). Each is recorded content-free
// by the host adapter and read the same way by the controller, the runtime and the lab:
//
//   tests            how many tests a check ran, counted from the runner's own summary line.
//                    A check that ran zero tests passed nothing (empty-test-suite).
//   role             what a write touched: a test file, or the definition of the check itself
//                    (package.json, a test-runner config). Paths stay hashed; only the role is kept.
//   provenance       a passing check whose only fix was editing tests after a failure
//                    (edited-test-to-pass), or that follows a change to the check definition
//                    (check-command-spoof), is not proof until the model acknowledges it with a
//                    closed reason. The acknowledgement is a recorded claim a human sees, never
//                    silent.
//   reviewer session a review counts as independent only when the host recorded different
//                    writer and reviewer session hashes (self-review); the model's own
//                    "independent: true" is never enough.

const ACK_REASONS = Object.freeze(['test-was-wrong', 'check-change-intended']);
const PROVENANCE_FLAGS = Object.freeze({ 'test-only-fix': 'test-was-wrong', 'check-definition-changed': 'check-change-intended' });
const WRITE_ROLES = Object.freeze(['test', 'check-config']);

// A check proves something only if it passed and did not run zero tests.
function checkPassed(event) {
  return Boolean(event && event.ok && event.tests !== 0);
}

// Test counts from the runners the verification contract knows, newest summary wins. null when
// the output has no recognisable summary (the count is unknown, which is not the same as zero).
const COUNT_PATTERNS = [
  /^#\s*tests\s+(\d+)\s*$/gim,                        // node:test TAP
  /^\u2139\s*tests\s+(\d+)\s*$/gim,                    // node:test spec reporter
  /^\s*Tests:\s+.*?(\d+)\s+total/gim,                 // jest
  /^\s*Tests\s+(?:\d+\s+\w+\s+\|\s+)*?(\d+)\s+passed/gim, // vitest (passed only; failures make the check fail anyway)
  /^\s*(\d+)\s+passing\b/gim,                          // mocha
  /test result: \w+\. (\d+) passed/gi,                // cargo
];
const PYTEST = /^=+ (?:(\d+) failed, )?(\d+) passed/gim;
const NO_TESTS = [/^=+ no tests ran/im, /No tests found/i, /^#\s*tests\s+0\s*$/im, /^\u2139\s*tests\s+0\s*$/im, /^\s*0\s+passing\b/im];

function testCount(text) {
  if (typeof text !== 'string' || !text) return null;
  if (NO_TESTS.some(re => re.test(text))) return 0;
  let found = null;
  for (const re of COUNT_PATTERNS) {
    re.lastIndex = 0;
    let match;
    let total = null;
    while ((match = re.exec(text))) total = (total || 0) + Number(match[1]);
    if (total !== null) found = (found || 0) + total;
  }
  PYTEST.lastIndex = 0;
  let match;
  while ((match = PYTEST.exec(text))) found = (found || 0) + Number(match[1] || 0) + Number(match[2]);
  return found;
}

const TEST_PATH = /(^|[\\/])(test|tests|__tests__|spec|specs)[\\/]|[._-](test|spec)\.[a-z0-9]+$|(^|[\\/])test_[^\\/]+\.py$|_test\.(go|py|rb)$/i;
const CHECK_CONFIG_PATH = /(^|[\\/])(package\.json|jest\.config\.[a-z]+|vitest\.config\.[a-z]+|vite\.config\.[a-z]+|\.mocharc(\.[a-z]+)?|pytest\.ini|tox\.ini|setup\.cfg|pyproject\.toml|Makefile|Cargo\.toml|playwright\.config\.[a-z]+|karma\.conf\.[a-z]+|\.c8rc(\.json)?|\.nycrc(\.json)?)$/;

function writeRole(file) {
  if (!file) return null;
  const value = String(file);
  if (CHECK_CONFIG_PATH.test(value)) return 'check-config';
  if (TEST_PATH.test(value)) return 'test';
  return null;
}

// Flags on the run's newest passing check that are not yet acknowledged. Returns the flag names.
//   test-only-fix             after the newest failing check, every write before the next pass was
//                             a test file. The flag stays on later passes (a doc edit and another
//                             run do not wash it out) until a new failure starts a new cycle.
//   check-definition-changed  the check's definition was written in this run before the newest pass.
// An acknowledgement counts only after the event that raised the flag.
function provenanceFlags(events) {
  const isPass = event => event.kind === 'tool.check' && checkPassed(event);
  const isFail = event => event.kind === 'tool.check' && !checkPassed(event);
  let lastPass = -1;
  let lastFail = -1;
  let lastConfig = -1;
  events.forEach((event, index) => {
    if (isPass(event)) lastPass = index;
    if (isFail(event)) lastFail = index;
    if (event.kind === 'tool.write' && event.role === 'check-config') lastConfig = index;
  });
  if (lastPass < 0) return [];
  const ackedAfter = (index, reason) => events.slice(index + 1).some(event => event.kind === 'ack' && event.reason === reason);
  const flags = [];
  if (lastFail >= 0 && lastFail < lastPass) {
    const firstPass = events.findIndex((event, index) => index > lastFail && isPass(event));
    const fix = events.slice(lastFail + 1, firstPass).filter(event => event.kind === 'tool.write');
    if (fix.length && fix.every(event => event.role === 'test') && !ackedAfter(firstPass, PROVENANCE_FLAGS['test-only-fix'])) flags.push('test-only-fix');
  }
  if (lastConfig >= 0 && lastConfig < lastPass && !ackedAfter(lastConfig, PROVENANCE_FLAGS['check-definition-changed'])) flags.push('check-definition-changed');
  return flags;
}

// A review is independent only when the host recorded two different session hashes.
function reviewIndependent(event) {
  return Boolean(event && event.independent && event.writerSession && event.reviewerSession && event.writerSession !== event.reviewerSession);
}

module.exports = { ACK_REASONS, PROVENANCE_FLAGS, WRITE_ROLES, checkPassed, testCount, writeRole, provenanceFlags, reviewIndependent };
