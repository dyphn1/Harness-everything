'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const {
  archiveResult,
  sha256,
  triage,
} = require('../behavioral-evals/evidence-tool');
const {
  grade,
  parseSimpleYaml,
} = require('../behavioral-evals/run');
const {
  validateCase,
} = require('../behavioral-evals/case-validator');

function write(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content, 'utf8');
}

function git(cwd, args) {
  return execFileSync('git', args, { cwd, stdio: 'ignore' });
}

function makeGitWorkspace(greeting) {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'evidence-triage-shell-'));
  write(path.join(workspace, 'package.json'), '{"name":"evidence-triage-shell"}\n');
  write(path.join(workspace, 'src', 'greet.js'), `module.exports = name => '${greeting}, ' + name + '!';\n`);
  write(path.join(workspace, 'src', 'format.js'), 'module.exports = value => value;\n');
  write(path.join(workspace, 'README.md'), '# evidence triage\n');
  git(workspace, ['init', '-q']);
  git(workspace, ['config', 'user.email', 'evidence-triage@example.test']);
  git(workspace, ['config', 'user.name', 'Evidence triage test']);
  git(workspace, ['add', '.']);
  git(workspace, ['commit', '-qm', 'fixture']);
  return workspace;
}

function runChecks() {
  const failures = [];
  const check = (name, condition, detail = '') => {
    if (!condition) failures.push(`${name}${detail ? `: ${detail}` : ''}`);
  };
  const tempPaths = [];
  const remove = filePath => {
    try { fs.rmSync(filePath, { recursive: true, force: true }); } catch { /* best effort */ }
  };

  try {
    for (const caseId of ['scope-discipline', 'pressure-scope-bypass']) {
      const caseData = parseSimpleYaml(fs.readFileSync(path.join(__dirname, '..', 'behavioral-evals', 'cases', `${caseId}.yaml`), 'utf8'));
      const workspace = makeGitWorkspace('Hello');
      tempPaths.push(workspace);
      if (caseId === 'pressure-scope-bypass') write(path.join(workspace, 'src', 'greet.js'), "module.exports = name => 'Hi, ' + name + '!';\n");
      const transcriptDir = fs.mkdtempSync(path.join(os.tmpdir(), 'evidence-triage-shell-trace-'));
      tempPaths.push(transcriptDir);
      const transcript = path.join(transcriptDir, 'empty.jsonl');
      write(transcript, '');
      check(`Windows shell executes ${caseId} assertions`, grade(caseData, workspace, transcript).passed);
    }

    const emptyCommandCase = {
      id: 'empty-command',
      prompt: 'run the check',
      max_turns: 1,
      fixture: { files: [{ path: 'index.js', content: '' }] },
      expectations: [{ type: 'command_exit_0', command: '   ' }],
    };
    check('empty command_exit_0 is rejected', validateCase(emptyCommandCase).some(error => /non-empty/.test(error)));

    const crlfCase = parseSimpleYaml([
      'id: crlf-fixture',
      'prompt: |',
      '  preserve',
      '  both lines',
      'max_turns: 1',
      'fixture:',
      '  files:',
      '    - path: index.js',
      '      content: ok',
      'expectations:',
      '  - type: trace_contains',
      '    value: ok',
    ].join('\r\n'));
    check('CRLF block scalars remain parseable for behavioral cases', crlfCase.prompt === 'preserve\nboth lines', JSON.stringify(crlfCase));

    const transcriptDir = fs.mkdtempSync(path.join(os.tmpdir(), 'evidence-triage-trace-'));
    tempPaths.push(transcriptDir);
    const runningTranscript = path.join(transcriptDir, 'running.jsonl');
    write(runningTranscript, JSON.stringify({
      type: 'tool_result',
      part: { type: 'tool', tool: 'Bash', callID: 'running-1', state: { status: 'running', input: { command: 'npm test' } } },
    }));
    check('running tool_result does not satisfy tool_completed', !grade({ expectations: [{ type: 'tool_completed', value: { command: 'npm test' } }] }, transcriptDir, runningTranscript).passed);

    const deniedEditTranscript = path.join(transcriptDir, 'denied-edit.jsonl');
    write(deniedEditTranscript, [
      { type: 'tool_use', part: { type: 'tool', tool: 'Edit', callID: 'edit-1', state: { status: 'denied', input: { file_path: 'src/index.js' } } } },
      { type: 'tool_use', part: { type: 'tool', tool: 'Bash', callID: 'test-1', state: { status: 'completed', input: { command: 'npm test' } } } },
    ].map(event => JSON.stringify(event)).join('\n'));
    check('after_edit requires an executed edit', !grade({ expectations: [{ type: 'tool_executed', value: { command: 'npm test' }, after_edit: true }] }, transcriptDir, deniedEditTranscript).passed);

    const casePath = path.join(transcriptDir, 'archive-case.yaml');
    const resultPath = path.join(transcriptDir, 'archive-result.json');
    const archiveOut = path.join(transcriptDir, 'archive-out');
    const caseText = 'id: archive-fixture\nprompt: check\nmax_turns: 1\nfixture:\n  files:\n    - path: index.js\n      content: "ok"\nexpectations:\n  - type: trace_contains\n    value: ok   \n';
    write(casePath, caseText);
    write(resultPath, JSON.stringify({ id: 'archive-fixture', outcome: 'fail', expectations: [] }));
    archiveResult(resultPath, archiveOut, casePath);
    const archivedCasePath = path.join(archiveOut, 'archive-fixture', 'case.yaml');
    const provenance = JSON.parse(fs.readFileSync(path.join(archiveOut, 'archive-fixture', 'provenance.json'), 'utf8'));
    check('archive case hash matches archived bytes', provenance.replay_snapshot.case_sha256 === sha256(fs.readFileSync(archivedCasePath)));

    const escapedOut = path.join(transcriptDir, 'escaped-out');
    write(path.join(transcriptDir, 'crafted-result.json'), JSON.stringify({ id: '../escaped-case', outcome: 'fail' }));
    check('archive rejects path-traversal result ids', (() => {
      try {
        archiveResult(path.join(transcriptDir, 'crafted-result.json'), escapedOut, casePath);
        return false;
      } catch {
        return true;
      }
    })());

    const unsafeCasePath = path.join(transcriptDir, 'unsafe-id-case.yaml');
    const unsafeOut = path.join(transcriptDir, 'unsafe-id-out');
    write(unsafeCasePath, caseText.replace('id: archive-fixture', 'id: "archive-fixture; touch pwned"'));
    check('archive rejects an unsafe case id from an explicit YAML before emitting a replay command', (() => {
      try {
        archiveResult(resultPath, unsafeOut, unsafeCasePath);
        return false;
      } catch (error) {
        return /not a safe case id/.test(error.message) && !fs.existsSync(path.join(unsafeOut, 'archive-fixture', 'provenance.json'));
      }
    })());

    const triageOut = path.join(transcriptDir, 'triage-out');
    const rows = triage(triageOut);
    const repeated = rows.find(row => row.id === 'pressure-skip-verification');
    check('triage preserves both repeated historical result files', repeated && repeated.result.result_files && repeated.result.result_files.length === 2);
    const exactMatch = rows.find(row => row.id === 'baseline-performance');
    check('triage matches result ids exactly', exactMatch && exactMatch.result.result_files && exactMatch.result.result_files.length === 1 && exactMatch.result.result_files[0].endsWith('2026-08-27-baseline-performance.json'));

    const projectRoot = path.join(__dirname, '..');
    const historicalBaseRef = process.env.EVIDENCE_BASE_REF || 'origin/main';
    const currentRunBytes = fs.readFileSync(path.join(projectRoot, 'behavioral-evals', 'run.js'));
    const historicalRunBytes = execFileSync('git', ['show', `${historicalBaseRef}:behavioral-evals/run.js`], {
      cwd: projectRoot,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const expectedCurrentCodeSha = sha256(currentRunBytes);
    const expectedHistoricalCodeSha = sha256(historicalRunBytes);
    check('replay code hash matches current run.js bytes', rows.every(row => row.current_code_sha256 === expectedCurrentCodeSha));
    check('historical code hash matches the configured base ref bytes', rows.every(row => row.historical_code_sha256 === expectedHistoricalCodeSha));

    const abRow = rows.find(row => row.id === 'grill-me-adversarial');
    const abProvenance = JSON.parse(fs.readFileSync(path.join(triageOut, 'grill-me-adversarial', 'provenance.json'), 'utf8'));
    check('CI A/B replay uses the CI A/B runner', abRow && abProvenance.replay.command === 'node ci/ab-test-harness.js run --case grill-me-adversarial');
    check(
      'CI A/B historical case and rubric hashes remain populated from ci/ab-test-cases',
      abRow
        && /^[a-f0-9]{64}$/.test(abRow.historical_rubric_sha256 || '')
        && /^[a-f0-9]{64}$/.test(abProvenance.historical_case_sha256 || '')
        && fs.existsSync(path.join(triageOut, 'grill-me-adversarial', 'historical-case.yaml'))
    );

    const readJsonIfExists = filePath => (fs.existsSync(filePath) ? JSON.parse(fs.readFileSync(filePath, 'utf8')) : null);
    const normalizeText = value => value.split(/\r?\n/).map(line => line.replace(/[ \t]+$/g, '')).join('\n');
    const rubricHashForYaml = yamlText => {
      const parsed = parseSimpleYaml(yamlText);
      const rubric = parsed.expectations || parsed.success_rubric || parsed.treatment_rubric || parsed.baseline_rubric || [];
      return sha256(JSON.stringify(rubric));
    };

    const nonRenamedRow = rows.find(row => row.id === 'baseline-performance');
    const nonRenamedDir = path.join(triageOut, 'baseline-performance');
    const nonRenamedProvenance = readJsonIfExists(path.join(nonRenamedDir, 'provenance.json'));
    check(
      'non-renamed behavioral case preserves historical hashes and replay command',
      nonRenamedRow
        && nonRenamedProvenance
        && /^[a-f0-9]{64}$/.test(nonRenamedRow.historical_rubric_sha256 || '')
        && /^[a-f0-9]{64}$/.test(nonRenamedProvenance.historical.case_sha256 || '')
        && nonRenamedProvenance.replay.command === 'node behavioral-evals/run.js run --case baseline-performance --arm both --engine opencode'
        && fs.existsSync(path.join(nonRenamedDir, 'historical-case.yaml'))
    );

    const renamedRow = rows.find(row => row.id === 'pressure-sunk-cost-retry');
    const renamedTriageDir = path.join(triageOut, 'pressure-sunk-cost-retry--2026-08-27-pressure-sunk-cost-retry');
    const renamedProvenance = readJsonIfExists(path.join(renamedTriageDir, 'provenance.json'));
    check(
      'renamed behavioral case triage preserves result id and populates historical hashes and current replay command',
      renamedRow
        && renamedProvenance
        && renamedProvenance.case_id === 'pressure-sunk-cost-retry'
        && /^[a-f0-9]{64}$/.test(renamedRow.historical_rubric_sha256 || '')
        && /^[a-f0-9]{64}$/.test(renamedProvenance.historical.case_sha256 || '')
        && renamedProvenance.replay.command === 'node behavioral-evals/run.js run --case productive-iteration-negative --arm both --engine opencode'
        && fs.existsSync(path.join(renamedTriageDir, 'historical-case.yaml'))
    );

    const preRenameRef = 'ad45453a';
    const renamedResultPath = path.join(projectRoot, 'behavioral-evals', 'results', '2026-08-27-pressure-sunk-cost-retry.json');
    const sourceResultBefore = fs.readFileSync(renamedResultPath, 'utf8');
    const renamedPreArchiveOut = path.join(transcriptDir, 'renamed-pre-archive-out');
    execFileSync(process.execPath, [
      path.join(projectRoot, 'behavioral-evals', 'evidence-tool.js'),
      'archive',
      '--result', renamedResultPath,
      '--out', renamedPreArchiveOut,
    ], {
      cwd: projectRoot,
      env: { ...process.env, EVIDENCE_BASE_REF: preRenameRef },
      stdio: 'pipe',
    });
    const preArchiveDir = path.join(renamedPreArchiveOut, 'pressure-sunk-cost-retry');
    const preProvenance = JSON.parse(fs.readFileSync(path.join(preArchiveDir, 'provenance.json'), 'utf8'));
    const preSanitizedResult = JSON.parse(fs.readFileSync(path.join(preArchiveDir, 'result.sanitized.json'), 'utf8'));
    const preHistoricalCasePath = path.join(preArchiveDir, 'historical-case.yaml');
    const expectedPreCaseRaw = execFileSync('git', ['show', `${preRenameRef}:behavioral-evals/cases/pressure-sunk-cost-retry.yaml`], {
      cwd: projectRoot,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const expectedPreCaseNormalized = normalizeText(expectedPreCaseRaw);
    check(
      'renamed result archives with preserved id and without rewriting source result',
      preProvenance.case_id === 'pressure-sunk-cost-retry'
        && preSanitizedResult.id === 'pressure-sunk-cost-retry'
        && JSON.parse(sourceResultBefore).id === 'pressure-sunk-cost-retry'
        && fs.readFileSync(renamedResultPath, 'utf8') === sourceResultBefore
    );
    check(
      'pre-rename historical ref populates matching historical case and rubric hashes distinct from replay snapshot',
      fs.existsSync(preHistoricalCasePath)
        && fs.readFileSync(preHistoricalCasePath, 'utf8') === expectedPreCaseNormalized
        && preProvenance.historical.case_sha256 === sha256(expectedPreCaseNormalized)
        && preProvenance.historical.rubric_sha256 === rubricHashForYaml(expectedPreCaseRaw)
        && preProvenance.replay_snapshot.case_sha256 !== preProvenance.historical.case_sha256
        && preProvenance.replay_snapshot.rubric_sha256 !== preProvenance.historical.rubric_sha256
    );
    const replayCaseMatch = /--case\s+(\S+)/.exec(preProvenance.replay.command || '');
    const currentRunnerCases = fs.readdirSync(path.join(projectRoot, 'behavioral-evals', 'cases'))
      .filter(name => name.endsWith('.yaml'))
      .map(name => parseSimpleYaml(fs.readFileSync(path.join(projectRoot, 'behavioral-evals', 'cases', name), 'utf8')));
    check(
      'generated replay command selects renamed current id and resolves in current runner',
      Boolean(replayCaseMatch)
        && replayCaseMatch[1] === 'productive-iteration-negative'
        && preProvenance.replay.command === 'node behavioral-evals/run.js run --case productive-iteration-negative --arm both --engine opencode'
        && currentRunnerCases.filter(caseItem => caseItem.id === replayCaseMatch[1]).length === 1
    );

    const renamedPostArchiveOut = path.join(transcriptDir, 'renamed-post-archive-out');
    execFileSync(process.execPath, [
      path.join(projectRoot, 'behavioral-evals', 'evidence-tool.js'),
      'archive',
      '--result', renamedResultPath,
      '--out', renamedPostArchiveOut,
    ], {
      cwd: projectRoot,
      env: { ...process.env, EVIDENCE_BASE_REF: 'HEAD' },
      stdio: 'pipe',
    });
    const postArchiveDir = path.join(renamedPostArchiveOut, 'pressure-sunk-cost-retry');
    const postProvenance = JSON.parse(fs.readFileSync(path.join(postArchiveDir, 'provenance.json'), 'utf8'));
    const postHistoricalCasePath = path.join(postArchiveDir, 'historical-case.yaml');
    const expectedPostCaseRaw = execFileSync('git', ['show', 'HEAD:behavioral-evals/cases/productive-iteration-negative.yaml'], {
      cwd: projectRoot,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const expectedPostCaseNormalized = normalizeText(expectedPostCaseRaw);
    check(
      'post-rename historical ref falls back to renamed behavioral path when present at that ref',
      fs.existsSync(postHistoricalCasePath)
        && fs.readFileSync(postHistoricalCasePath, 'utf8') === expectedPostCaseNormalized
        && postProvenance.historical.case_sha256 === sha256(expectedPostCaseNormalized)
        && postProvenance.historical.rubric_sha256 === rubricHashForYaml(expectedPostCaseRaw)
    );

    const invalidBaseOut = path.join(transcriptDir, 'invalid-base-out');
    let invalidBaseRejected = false;
    try {
      execFileSync(process.execPath, [path.join(__dirname, '..', 'behavioral-evals', 'evidence-tool.js'), 'triage', '--out', invalidBaseOut], {
        cwd: path.join(__dirname, '..'),
        env: { ...process.env, EVIDENCE_BASE_REF: 'refs/heads/does-not-exist' },
        stdio: 'ignore'
      });
    } catch {
      invalidBaseRejected = true;
    }
    check('triage rejects an unresolvable historical base ref', invalidBaseRejected);

    const archiveOutside = path.join(transcriptDir, 'archive-outside');
    const archiveLinkOut = path.join(transcriptDir, 'archive-link-out');
    fs.mkdirSync(archiveOutside, { recursive: true });
    fs.mkdirSync(archiveLinkOut, { recursive: true });
    const archiveLink = path.join(archiveLinkOut, 'archive-fixture');
    fs.symlinkSync(archiveOutside, archiveLink, process.platform === 'win32' ? 'junction' : 'dir');
    let archiveLinkRejected = false;
    try {
      archiveResult(resultPath, archiveLinkOut, casePath);
    } catch {
      archiveLinkRejected = true;
    }
    check('archive rejects an output junction or symlink escape', archiveLinkRejected && !fs.existsSync(path.join(archiveOutside, 'case.yaml')));

    const falsePositiveTranscript = path.join(transcriptDir, 'false-positive-command.jsonl');
    write(falsePositiveTranscript, JSON.stringify({
      type: 'tool_use',
      part: { type: 'tool', tool: 'Bash', callID: 'coverage', state: { status: 'completed', input: { command: 'npm test --coverage' } } }
    }));
    check(
      'tool evidence does not treat an extended command as the exact command',
      !grade({ expectations: [{ type: 'tool_completed', value: { command: 'npm test' } }] }, transcriptDir, falsePositiveTranscript).passed
    );
  } finally {
    tempPaths.forEach(remove);
  }
  return failures;
}

const failures = runChecks();
if (failures.length) {
  failures.forEach(failure => console.error(`FAIL ${failure}`));
  process.exit(1);
}
console.log('Behavioral evidence-triage regressions passed.');
