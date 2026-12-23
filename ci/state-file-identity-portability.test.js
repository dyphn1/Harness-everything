// Refs #548
'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { test } = require('node:test');
const acorn = require('acorn');
const walk = require('acorn-walk');
const { skillPath } = require('./lib/skill-paths');

const ROOT = path.resolve(__dirname, '..');
const REPORT_WRITER = path.join(ROOT, 'scripts', 'report-write.js');
const ERRORS_SYNC = path.join(ROOT, 'scripts', 'experience-index-sync.js');
const PROMOTE = skillPath('experience-bootstrap', 'scripts', 'promote.js');
const SCAN = skillPath('experience-bootstrap', 'scripts', 'scan.js');
const LARGE = 2n ** 60n;

function canonical(file) {
  return fs.realpathSync.native ? fs.realpathSync.native(file) : fs.realpathSync(file);
}

function tempDir(t, prefix) {
  const dir = fs.mkdtempSync(path.join(canonical(os.tmpdir()), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function runNode(args, { preload, cwd = ROOT, env = process.env } = {}) {
  return spawnSync(process.execPath, [...(preload ? ['-r', preload] : []), ...args], {
    cwd,
    env,
    encoding: 'utf8',
  });
}

function writeStatPreload(file, body) {
  fs.writeFileSync(file, body, 'utf8');
  return file;
}

test('548 report-write allows distinct files whose 64-bit dev/ino collide as Number (#546 witness)', t => {
  assert.equal(Number(LARGE), Number(LARGE + 1n), 'fixture IDs must collide when converted to Number');

  const dir = tempDir(t, 'harness-548-report-');
  const raw = path.join(dir, 'raw.txt');
  const output = path.join(dir, 'report.md');
  fs.writeFileSync(raw, 'First\nSTATUS: DONE\n');
  fs.writeFileSync(output, 'Previous\nSTATUS: DONE\n');

  for (const scenario of ['distinct-ino', 'distinct-dev', 'same-alias']) {
    fs.writeFileSync(output, 'Previous\nSTATUS: DONE\n');
    const preload = writeStatPreload(path.join(dir, `preload-${scenario}.cjs`), `
      'use strict';
      const fs = require('node:fs');
      const path = require('node:path');
      const norm = p => {
        const resolved = path.resolve(String(p));
        return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
      };
      const rawKey = norm(${JSON.stringify(raw)});
      const outKey = norm(${JSON.stringify(output)});
      const large = ${LARGE}n;
      const scenario = ${JSON.stringify(scenario)};
      const origStatSync = fs.statSync;
      fs.statSync = function (file, options) {
        const result = origStatSync.call(this, file, options);
        const key = norm(file);
        if (key === rawKey || key === outKey) {
          const isOut = key === outKey;
          const conv = value => (options && options.bigint ? value : Number(value));
          result.ino = conv(large + (isOut && scenario === 'distinct-ino' ? 1n : 0n));
          result.dev = conv(large + (isOut && scenario === 'distinct-dev' ? 1n : 0n));
        }
        return result;
      };
    `);

    const result = runNode(
      [REPORT_WRITER, 'write', '--output', output, '--status', 'DONE', '--from-codex-output', raw],
      { preload }
    );

    if (scenario === 'same-alias') {
      assert.notEqual(result.status, 0, 'true alias must still be rejected');
      assert.match(result.stderr, /report-write: output aliases an input file/);
      assert.equal(fs.readFileSync(output, 'utf8'), 'Previous\nSTATUS: DONE\n');
    } else {
      assert.equal(result.status, 0, `${scenario} failed: ${result.stderr || result.stdout}`);
      assert.equal(fs.readFileSync(output, 'utf8'), 'First\nSTATUS: DONE\n');
    }
  }
});

test('548 report-write rejects a zero-inode parent-directory alias and preserves the raw input', t => {
  const dir = tempDir(t, 'harness-548-alias-');
  const files = path.join(dir, 'files');
  fs.mkdirSync(files);
  const raw = path.join(files, 'raw.txt');
  const aliasDir = path.join(dir, 'alias-dir');
  const aliased = path.join(aliasDir, 'raw.txt');
  fs.symlinkSync(files, aliasDir, process.platform === 'win32' ? 'junction' : 'dir');
  const rawBytes = Buffer.from('First\n');
  fs.writeFileSync(raw, rawBytes);

  // Simulate a stat backend that reports inode zero for Number and bigint stats alike.
  const preload = writeStatPreload(path.join(dir, 'preload-zero-ino.cjs'), `
    'use strict';
    const fs = require('node:fs');
    const path = require('node:path');
    const norm = p => {
      const resolved = path.resolve(String(p));
      return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
    };
    const rawKey = norm(${JSON.stringify(raw)});
    const aliasKey = norm(${JSON.stringify(aliased)});
    const origStatSync = fs.statSync;
    fs.statSync = function (file, options) {
      const result = origStatSync.call(this, file, options);
      const key = norm(file);
      if (key === rawKey || key === aliasKey) {
        result.ino = options && options.bigint ? 0n : 0;
      }
      return result;
    };
  `);

  const result = runNode(
    [REPORT_WRITER, 'write', '--output', aliased, '--status', 'DONE', '--from-codex-output', raw],
    { preload }
  );

  assert.notEqual(result.status, 0, 'zero-inode directory alias must be rejected');
  assert.match(result.stderr, /report-write: output aliases an input file/);
  assert.deepEqual(fs.readFileSync(raw), rawBytes, 'raw input bytes must be preserved');
});

test('548 errors-sync detects a swapped index whose 64-bit ino collides as Number', t => {
  assert.equal(Number(LARGE), Number(LARGE + 1n), 'fixture IDs must collide when converted to Number');

  const root = tempDir(t, 'harness-548-errors-sync-');
  const errorsDir = path.join(root, '.agents', 'harness-everything', 'errors');
  fs.mkdirSync(errorsDir, { recursive: true });
  fs.writeFileSync(path.join(errorsDir, 'E-0001-sample.md'), [
    '---',
    'id: E-0001',
    'signature: sample-error',
    'class: test',
    'title: "Sample"',
    'scope: in',
    'status: open',
    '---',
    '',
    'Body.',
    '',
  ].join('\n'));

  const initial = runNode([ERRORS_SYNC, '--root', root]);
  assert.equal(initial.status, 0, initial.stderr || initial.stdout);
  const indexFile = path.join(errorsDir, 'index.jsonl');
  assert.equal(fs.existsSync(indexFile), true);

  // Control: consistent bigint identity (> MAX_SAFE_INTEGER) passes both write and --check.
  const samePreload = writeStatPreload(path.join(root, 'preload-same.cjs'), `
    'use strict';
    const fs = require('node:fs');
    const path = require('node:path');
    const norm = p => {
      const resolved = path.resolve(String(p));
      return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
    };
    const indexKey = norm(${JSON.stringify(indexFile)});
    const large = ${LARGE}n;
    const origLstat = fs.lstatSync;
    const origFstat = fs.fstatSync;
    const origOpen = fs.openSync;
    const indexFds = new Set();
    fs.openSync = function (file, ...rest) {
      const fd = origOpen.call(this, file, ...rest);
      if (norm(file) === indexKey) indexFds.add(fd);
      return fd;
    };
    fs.lstatSync = function (file, options) {
      const res = origLstat.call(this, file, options);
      if (norm(file) === indexKey) {
        const conv = value => (options && options.bigint ? value : Number(value));
        res.dev = conv(large);
        res.ino = conv(large);
      }
      return res;
    };
    fs.fstatSync = function (fd, options) {
      const res = origFstat.call(this, fd, options);
      if (indexFds.has(fd)) {
        const conv = value => (options && options.bigint ? value : Number(value));
        res.dev = conv(large);
        res.ino = conv(large);
      }
      return res;
    };
  `);
  const sameWrite = runNode([ERRORS_SYNC, '--root', root], { preload: samePreload });
  assert.equal(sameWrite.status, 0, `same-identity write failed: ${sameWrite.stderr || sameWrite.stdout}`);
  const sameCheck = runNode([ERRORS_SYNC, '--check', '--root', root], { preload: samePreload });
  assert.equal(sameCheck.status, 0, `same-identity check failed: ${sameCheck.stderr || sameCheck.stdout}`);

  // Regression: lstatSync reports large, fstatSync reports large + 1n (Number-equal, BigInt-distinct).
  const swapPreload = writeStatPreload(path.join(root, 'preload-swap.cjs'), `
    'use strict';
    const fs = require('node:fs');
    const path = require('node:path');
    const norm = p => {
      const resolved = path.resolve(String(p));
      return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
    };
    const indexKey = norm(${JSON.stringify(indexFile)});
    const large = ${LARGE}n;
    const origLstat = fs.lstatSync;
    const origFstat = fs.fstatSync;
    const origOpen = fs.openSync;
    const indexFds = new Set();
    fs.openSync = function (file, ...rest) {
      const fd = origOpen.call(this, file, ...rest);
      if (norm(file) === indexKey) indexFds.add(fd);
      return fd;
    };
    fs.lstatSync = function (file, options) {
      const res = origLstat.call(this, file, options);
      if (norm(file) === indexKey) {
        const conv = value => (options && options.bigint ? value : Number(value));
        res.dev = conv(large);
        res.ino = conv(large);
      }
      return res;
    };
    fs.fstatSync = function (fd, options) {
      const res = origFstat.call(this, fd, options);
      if (indexFds.has(fd)) {
        const conv = value => (options && options.bigint ? value : Number(value));
        res.dev = conv(large);
        res.ino = conv(large + 1n);
      }
      return res;
    };
  `);
  const swapCheck = runNode([ERRORS_SYNC, '--check', '--root', root], { preload: swapPreload });
  assert.notEqual(swapCheck.status, 0, 'swapped index with Number-colliding 64-bit ino must be rejected');
  assert.match(swapCheck.stderr, /target index changed while it was being read/);
});

test('548 errors-sync refuses Number-colliding index identity at publication and preserves bytes', t => {
  assert.equal(Number(LARGE), Number(LARGE + 1n), 'fixture IDs must collide when converted to Number');

  const root = tempDir(t, 'harness-548-publication-');
  const errorsDir = path.join(root, '.agents', 'harness-everything', 'errors');
  fs.mkdirSync(errorsDir, { recursive: true });
  fs.writeFileSync(path.join(errorsDir, 'E-0001-sample.md'), [
    '---', 'id: E-0001', 'signature: sample-error', 'class: test', 'title: "Sample"',
    'scope: in', 'status: open', '---', '', 'Body.', ''
  ].join('\n'));
  const initial = runNode([ERRORS_SYNC, '--root', root]);
  assert.equal(initial.status, 0, initial.stderr || initial.stdout);
  const indexFile = path.join(errorsDir, 'index.jsonl');
  const originalBytes = fs.readFileSync(indexFile);

  function publicationPreload(file, collide) {
    return writeStatPreload(file, `
      'use strict';
      const fs = require('node:fs');
      const path = require('node:path');
      const indexKey = path.resolve(${JSON.stringify(indexFile)});
      const large = ${LARGE}n;
      const collide = ${JSON.stringify(collide)};
      const originalLstat = fs.lstatSync;
      const originalOpen = fs.openSync;
      const originalFstat = fs.fstatSync;
      const indexFds = new Set();
      let indexReads = 0;
      fs.lstatSync = function (file, options) {
        const result = originalLstat.call(this, file, options);
        if (path.resolve(String(file)) === indexKey) {
          indexReads++;
          const ino = collide && indexReads >= 4 ? large + 1n : large;
          const convert = value => options && options.bigint ? value : Number(value);
          result.dev = convert(large);
          result.ino = convert(ino);
        }
        return result;
      };
      fs.openSync = function (file, ...args) {
        const fd = originalOpen.call(this, file, ...args);
        if (path.resolve(String(file)) === indexKey) indexFds.add(fd);
        return fd;
      };
      fs.fstatSync = function (fd, options) {
        const result = originalFstat.call(this, fd, options);
        if (indexFds.has(fd)) {
          const convert = value => options && options.bigint ? value : Number(value);
          result.dev = convert(large);
          result.ino = convert(large);
        }
        return result;
      };
    `);
  }

  const collision = runNode([ERRORS_SYNC, '--root', root], {
    preload: publicationPreload(path.join(root, 'preload-collision.cjs'), true)
  });
  assert.notEqual(collision.status, 0, 'distinct bigint IDs that collide as Number must refuse publication');
  assert.match(collision.stderr, /target index changed before publication/);
  assert.deepEqual(fs.readFileSync(indexFile), originalBytes, 'refusal preserves the prior index bytes');
  assert.equal(fs.readdirSync(errorsDir).some(name => name.endsWith('.tmp')), false,
    'refusal removes the unpublished temporary index');

  const same = runNode([ERRORS_SYNC, '--root', root], {
    preload: publicationPreload(path.join(root, 'preload-same.cjs'), false)
  });
  assert.equal(same.status, 0, `same-ID positive control failed: ${same.stderr || same.stdout}`);
  assert.deepEqual(fs.readFileSync(indexFile), originalBytes, 'positive control publishes the expected index bytes');
});

test('548 promote refuses Number-colliding opened-index identity before changing the ledger', t => {
  assert.equal(Number(LARGE), Number(LARGE + 1n), 'fixture IDs must collide when converted to Number');
  const scratch = tempDir(t, 'harness-548-promote-');
  const target = path.join(scratch, 'target');
  const errorsDir = path.join(target, '.agents', 'harness-everything', 'errors');
  fs.mkdirSync(errorsDir, { recursive: true });
  fs.writeFileSync(path.join(errorsDir, 'E-0001-fixture.md'), [
    '---', 'id: E-0001', 'signature: fixture', 'class: test', 'title: "Fixture"',
    'scope: in', 'status: lesson', '---', '', 'A synthetic ledger record.', ''
  ].join('\n'));
  fs.mkdirSync(path.join(target, 'src'), { recursive: true });
  const parser = path.join(target, 'src', 'parser.js');
  fs.writeFileSync(parser, 'module.exports = value => value;\n');
  function git(args, seconds = 0) {
    const date = new Date(Date.parse('2024-01-02T03:04:05.000Z') + seconds * 1000).toISOString();
    const result = spawnSync('git', ['-C', target, ...args], {
      encoding: 'utf8',
      env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', HUSKY: '0',
        GIT_AUTHOR_NAME: '548 Fixture', GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
        GIT_COMMITTER_NAME: '548 Fixture', GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
        GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date }
    });
    assert.equal(result.status, 0, `git ${args.join(' ')} failed: ${result.stderr}`);
  }
  git(['init', '-q']);
  git(['add', '-A']);
  git(['commit', '-q', '-m', 'feat: seed parser fixture']);
  fs.writeFileSync(parser, 'module.exports = value => value == null ? "" : value;\n');
  git(['add', '-A']);
  git(['commit', '-q', '-m', 'fix: preserve parser boundary'], 1);
  fs.writeFileSync(parser, 'module.exports = value => String(value ?? "");\n');
  git(['add', '-A']);
  git(['commit', '-q', '-m', 'fix: handle parser edge case'], 2);

  const sync = runNode([ERRORS_SYNC, '--root', target]);
  assert.equal(sync.status, 0, sync.stderr || sync.stdout);
  const indexFile = path.join(errorsDir, 'index.jsonl');
  const scanDir = path.join(scratch, 'scan');
  const scanned = runNode([SCAN, '--root', target, '--out', scanDir, '--no-memory', '--json']);
  assert.equal(scanned.status, 0, `scanner failed: ${scanned.stderr || scanned.stdout}`);
  const reportPayload = JSON.parse(scanned.stdout);
  const reportFile = reportPayload.reportJson;
  const reportBytes = fs.readFileSync(reportFile);
  const report = JSON.parse(reportBytes.toString('utf8'));
  const candidate = report.candidates.find(item => item.sites.includes('src/parser.js')
    && item.sources.some(source => source.type === 'git'));
  assert.ok(candidate, 'the real scanner found a durable Git candidate for the target fixture');
  const approvalFile = path.join(scratch, 'approval.json');
  fs.writeFileSync(approvalFile, JSON.stringify({
    schemaVersion: 1,
    candidateId: candidate.id,
    reportSha256: crypto.createHash('sha256').update(reportBytes).digest('hex'),
    targetRoot: fs.realpathSync.native(target),
    approvedBy: 'fixture-owner',
    approvedAt: '2026-11-30T12:00:00.000Z',
    record: {
      signature: 'parser-edge-case', class: 'test-coupling', title: 'Parser edge case regressed',
      violates: 'The parser preserves the approved token boundary.', scope: 'in', status: 'lesson',
      sites: ['src/parser.js'], sourcesNote: 'Synthetic durable source evidence for the collision witness.'
    }
  }, null, 2));
  const before = Object.fromEntries(fs.readdirSync(errorsDir).sort().map(name => [
    name, fs.readFileSync(path.join(errorsDir, name)).toString('base64')
  ]));

  function promotePreload(file, collide) {
    return writeStatPreload(file, `
      'use strict';
      const fs = require('node:fs');
      const path = require('node:path');
      const indexKey = path.resolve(${JSON.stringify(indexFile)});
      const large = ${LARGE}n;
      const collide = ${JSON.stringify(collide)};
      const originalLstat = fs.lstatSync;
      const originalOpen = fs.openSync;
      const originalFstat = fs.fstatSync;
      const indexFds = new Set();
      fs.lstatSync = function (file, options) {
        const result = originalLstat.call(this, file, options);
        if (path.resolve(String(file)) === indexKey) {
          const convert = value => options && options.bigint ? value : Number(value);
          result.dev = convert(large);
          result.ino = convert(large);
        }
        return result;
      };
      fs.openSync = function (file, ...args) {
        const fd = originalOpen.call(this, file, ...args);
        if (path.resolve(String(file)) === indexKey) indexFds.add(fd);
        return fd;
      };
      fs.fstatSync = function (fd, options) {
        const result = originalFstat.call(this, fd, options);
        if (indexFds.has(fd)) {
          const convert = value => options && options.bigint ? value : Number(value);
          result.dev = convert(large);
          result.ino = convert(collide ? large + 1n : large);
        }
        return result;
      };
    `);
  }
  function invoke(preload) {
    return runNode([PROMOTE, '--target', target, '--report', reportFile, '--approval', approvalFile,
      '--harness', ROOT, '--json'], { preload });
  }
  const refused = invoke(promotePreload(path.join(scratch, 'preload-collision.cjs'), true));
  assert.notEqual(refused.status, 0, 'a distinct opened index ID must be refused');
  assert.match(refused.stdout, /index changed while it was being read/);
  const afterRefusal = Object.fromEntries(fs.readdirSync(errorsDir).sort().map(name => [
    name, fs.readFileSync(path.join(errorsDir, name)).toString('base64')
  ]));
  assert.deepEqual(afterRefusal, before, 'refusal preserves all ledger names and bytes');

  const accepted = invoke(promotePreload(path.join(scratch, 'preload-same.cjs'), false));
  assert.equal(accepted.status, 0, `same-ID positive control failed: ${accepted.stderr || accepted.stdout}`);
  assert.equal(JSON.parse(accepted.stdout).ok, true, 'same-ID control reaches successful promotion');
});

// --- Guard: every non-test JS `.ino` access must originate from a `{ bigint: true }` stat call ---

const STAT_METHODS = new Set(['statSync', 'lstatSync', 'fstatSync']);
const EXCLUDED_DIRS = new Set(['.git', '.worktrees', '.w', 'node_modules', 'ci', 'evals', 'benchmarks', 'behavioral-evals']);

function listNonTestJsFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (EXCLUDED_DIRS.has(entry.name)) continue;
      listNonTestJsFiles(path.join(dir, entry.name), out);
    } else if (entry.isFile() && /\.(?:js|mjs|cjs)$/.test(entry.name)) {
      out.push(path.join(dir, entry.name));
    }
  }
  return out;
}

function isStatCall(node) {
  return node && node.type === 'CallExpression'
    && node.callee.type === 'MemberExpression'
    && !node.callee.computed
    && node.callee.property.type === 'Identifier'
    && STAT_METHODS.has(node.callee.property.name);
}

function inoPropertyName(node) {
  if (!node.computed && node.property.type === 'Identifier') return node.property.name;
  if (node.computed && node.property.type === 'Literal' && typeof node.property.value === 'string') {
    return node.property.value;
  }
  return null;
}

function hasBigIntTrueOption(callNode) {
  const opts = callNode.arguments[1];
  if (!opts || opts.type !== 'ObjectExpression') return false;
  return opts.properties.some(prop =>
    prop.type === 'Property'
    && !prop.computed
    && ((prop.key.type === 'Identifier' && prop.key.name === 'bigint')
      || (prop.key.type === 'Literal' && prop.key.value === 'bigint'))
    && prop.value.type === 'Literal'
    && prop.value.value === true
  );
}

function parseProgram(source, file) {
  const clean = source.startsWith('#!') ? `//${source.slice(2)}` : source;
  try {
    return acorn.parse(clean, { ecmaVersion: 'latest', sourceType: 'script', locations: true });
  } catch (_) {
    return acorn.parse(clean, { ecmaVersion: 'latest', sourceType: 'module', locations: true });
  }
}

function findNonBigIntInoViolations(source, label) {
  if (!source.includes('.ino') && !/\bino\b/.test(source)) return [];
  const ast = parseProgram(source, label);

  // Collect function declarations and expressions by name, plus per-scope variable bindings.
  const functions = new Map();
  const callsByName = new Map();
  const bindingsByScope = new Map(); // scopeNode -> Map<varName, Expression[]>
  const parentOf = new Map();

  function recordBinding(scopeNode, name, expr) {
    if (!bindingsByScope.has(scopeNode)) bindingsByScope.set(scopeNode, new Map());
    const map = bindingsByScope.get(scopeNode);
    if (!map.has(name)) map.set(name, []);
    if (expr) map.get(name).push(expr);
  }

  function isFnNode(node) {
    return node.type === 'FunctionDeclaration' || node.type === 'FunctionExpression' || node.type === 'ArrowFunctionExpression';
  }

  function isScopeNode(node) {
    return node.type === 'Program' || node.type === 'BlockStatement' || isFnNode(node);
  }

  function nearestScope(ancestors) {
    return [...ancestors].reverse().find(isScopeNode) || ast;
  }

  function enclosingFn(ancestors) {
    return [...ancestors].reverse().find(isFnNode) || ast;
  }

  function enclosingScope(ancestors) {
    return [...ancestors].slice(0, -1).reverse().find(isScopeNode) || ast;
  }

  // Pass 1: build scope tree, function table, and variable declarations.
  walk.ancestor(ast, {
    FunctionDeclaration(node, ancestors) {
      if (node.id) functions.set(node.id.name, node);
      parentOf.set(node, enclosingScope(ancestors));
    },
    BlockStatement(node, ancestors) {
      parentOf.set(node, enclosingScope(ancestors));
    },
    FunctionExpression(node, ancestors) {
      parentOf.set(node, enclosingScope(ancestors));
    },
    ArrowFunctionExpression(node, ancestors) {
      parentOf.set(node, enclosingScope(ancestors));
    },
    VariableDeclarator(node, ancestors) {
      if (node.id.type !== 'Identifier') return;
      if (node.init && (node.init.type === 'FunctionExpression' || node.init.type === 'ArrowFunctionExpression')) {
        functions.set(node.id.name, node.init);
      }
      const decl = ancestors[ancestors.length - 2];
      const scope = decl && decl.kind === 'var' ? enclosingFn(ancestors) : nearestScope(ancestors);
      recordBinding(scope, node.id.name, node.init || null);
    },
  });

  // Pass 2: attach assignments to their declaring lexical scope and index calls.
  walk.ancestor(ast, {
    AssignmentExpression(node, ancestors) {
      if (node.left.type !== 'Identifier') return;
      const fn = enclosingFn(ancestors);
      let cursor = nearestScope(ancestors);
      while (cursor) {
        if (bindingsByScope.get(cursor)?.has(node.left.name)) {
          recordBinding(cursor, node.left.name, node.right);
          return;
        }
        if (cursor === fn) break;
        cursor = parentOf.get(cursor);
      }
      recordBinding(fn, node.left.name, node.right);
    },
    CallExpression(node, ancestors) {
      if (node.callee.type === 'Identifier') {
        if (!callsByName.has(node.callee.name)) callsByName.set(node.callee.name, []);
        callsByName.get(node.callee.name).push({ call: node, scope: nearestScope(ancestors), fn: enclosingFn(ancestors) });
      }
    },
  });

  function isNullLiteral(expr) {
    return expr && expr.type === 'Literal' && expr.value === null;
  }

  function verifyExpr(expr, scopeNode, fnNode, propPath, seen) {
    if (!expr) return { ok: false, reason: 'missing initializer' };
    const key = `${expr.start}:${expr.end}:${propPath.join('.')}`;
    if (seen.has(key)) return { ok: true };
    seen.add(key);

    if (isNullLiteral(expr)) return { ok: true };

    if (isStatCall(expr)) {
      if (propPath.length !== 0) return { ok: false, reason: 'unexpected property chain on stat call' };
      return hasBigIntTrueOption(expr)
        ? { ok: true }
        : { ok: false, reason: `${expr.callee.property.name}() without { bigint: true } at line ${expr.loc.start.line}` };
    }

    if (expr.type === 'ObjectExpression' && propPath.length > 0) {
      const [head, ...rest] = propPath;
      const prop = expr.properties.find(p =>
        p.type === 'Property' && !p.computed
        && ((p.key.type === 'Identifier' && p.key.name === head)
          || (p.key.type === 'Literal' && p.key.value === head))
      );
      if (!prop) return { ok: false, reason: `object literal missing property ${head}` };
      return verifyExpr(prop.value, scopeNode, fnNode, rest, seen);
    }

    if (expr.type === 'Identifier') {
      return verifyIdentifier(expr.name, scopeNode, fnNode, propPath, seen);
    }

    if (expr.type === 'MemberExpression') {
      const property = inoPropertyName(expr);
      if (property) return verifyExpr(expr.object, scopeNode, fnNode, [property, ...propPath], seen);
    }

    if (expr.type === 'CallExpression' && expr.callee.type === 'Identifier') {
      const targetFn = functions.get(expr.callee.name);
      if (!targetFn) return { ok: false, reason: `untraced call ${expr.callee.name}()` };
      const returns = [];
      walk.ancestor(targetFn.body, {
        ReturnStatement(ret, ancestors) {
          if (ret.argument) returns.push({ arg: ret.argument, scope: nearestScope(ancestors) });
        },
      });
      if (targetFn.type === 'ArrowFunctionExpression' && targetFn.body.type !== 'BlockStatement') {
        returns.push({ arg: targetFn.body, scope: parentOf.get(targetFn) || ast });
      }
      if (!returns.length) return { ok: false, reason: `${expr.callee.name}() has no return value` };
      let verifiedStat = false;
      for (const ret of returns) {
        if (isNullLiteral(ret.arg)) continue;
        const check = verifyExpr(ret.arg, ret.scope, targetFn, propPath, seen);
        if (!check.ok) return check;
        verifiedStat = true;
      }
      return verifiedStat ? { ok: true } : { ok: false, reason: `${expr.callee.name}() only returns null` };
    }

    return { ok: false, reason: `untraced expression (${expr.type}) at line ${expr.loc.start.line}` };
  }

  function verifyIdentifier(name, scopeNode, fnNode, propPath, seen) {
    const key = `id:${scopeNode.start}:${name}:${propPath.join('.')}`;
    if (seen.has(key)) return { ok: true };
    seen.add(key);

    // Walk lexical scopes up to fnNode (inclusive).
    let cursor = scopeNode;
    while (cursor) {
      const bindings = bindingsByScope.get(cursor)?.get(name);
      if (bindings && bindings.length > 0) {
        let verified = false;
        for (const expr of bindings) {
          if (isNullLiteral(expr)) continue;
          const check = verifyExpr(expr, cursor, fnNode, propPath, seen);
          if (!check.ok) return check;
          verified = true;
        }
        return verified ? { ok: true } : { ok: false, reason: `${name} only assigned null` };
      }
      if (cursor === fnNode) break;
      cursor = parentOf.get(cursor);
    }

    // Check if identifier is a parameter of fnNode; trace all call sites.
    if (fnNode.params) {
      const paramIndex = fnNode.params.findIndex(p => p.type === 'Identifier' && p.name === name);
      if (paramIndex !== -1 && fnNode.id) {
        const callSites = callsByName.get(fnNode.id.name) || [];
        if (!callSites.length) return { ok: false, reason: `parameter ${name} of ${fnNode.id.name}() has no call sites` };
        for (const { call, scope, fn } of callSites) {
          const arg = call.arguments[paramIndex];
          const check = verifyExpr(arg, scope, fn, propPath, seen);
          if (!check.ok) return check;
        }
        return { ok: true };
      }
    }

    return { ok: false, reason: `untraced identifier ${name}` };
  }

  const violations = [];
  walk.ancestor(ast, {
    VariableDeclarator(node, ancestors) {
      if (node.id.type !== 'ObjectPattern' || !node.init) return;
      const hasIno = node.id.properties.some(property => property.type === 'Property'
        && ((property.key.type === 'Identifier' && property.key.name === 'ino')
          || (property.key.type === 'Literal' && property.key.value === 'ino')));
      if (!hasIno) return;
      const scopeNode = nearestScope(ancestors);
      const fnNode = enclosingFn(ancestors);
      const check = verifyExpr(node.init, scopeNode, fnNode, [], new Set());
      if (!check.ok) violations.push(`${label}:${node.loc.start.line}: destructured ino from ${check.reason}`);
    },
    MemberExpression(node, ancestors) {
      if (inoPropertyName(node) !== 'ino') return;
      const scopeNode = nearestScope(ancestors);
      const fnNode = enclosingFn(ancestors);
      const check = verifyExpr(node.object, scopeNode, fnNode, [], new Set());
      if (!check.ok) {
        violations.push(`${label}:${node.loc.start.line}: ${check.reason}`);
      }
    },
  });
  return violations;
}

test('548 guard: every non-test JS .ino access comes from a { bigint: true } stat', () => {
  // Self-check: guard must reject a new Number-ino comparison and accept a bigint one.
  const badSample = `
    const fs = require('node:fs');
    function same(a, b) {
      const x = fs.statSync(a);
      const y = fs.statSync(b);
      return x.dev === y.dev && x.ino === y.ino;
    }
  `;
  const goodSample = `
    const fs = require('node:fs');
    const same = (a, b) => {
      const x = fs.statSync(a, { bigint: true });
      const y = fs.statSync(b, { bigint: true });
      return x.ino > 0n && x.dev === y.dev && x.ino === y.ino;
    };
  `;
  const destructuredNumberSample = `
    const fs = require('node:fs');
    function same(a, b) {
      const { ino: left } = fs.statSync(a);
      const { ino: right } = fs.statSync(b);
      return left === right;
    }
  `;
  const computedNumberSample = `
    const fs = require('node:fs');
    function same(a, b) {
      const left = fs.statSync(a);
      const right = fs.statSync(b);
      return left['ino'] === right['ino'];
    }
  `;
  const arrowHelperSample = `
    const fs = require('node:fs');
    const stat = file => fs.statSync(file, { bigint: true });
    const same = (a, b) => stat(a).ino === stat(b).ino;
  `;
  assert.ok(findNonBigIntInoViolations(badSample, 'bad.js').length > 0, 'guard must fail on Number-ino comparison');
  assert.ok(findNonBigIntInoViolations(destructuredNumberSample, 'destructured.js').length > 0,
    'guard must fail on Number-ino reads through destructuring');
  assert.ok(findNonBigIntInoViolations(computedNumberSample, 'computed.js').length > 0,
    'guard must fail on Number-ino reads through computed access');
  assert.deepEqual(findNonBigIntInoViolations(goodSample, 'good.js'), [], 'guard must accept bigint-ino comparison');
  assert.deepEqual(findNonBigIntInoViolations(arrowHelperSample, 'arrow-helper.js'), [],
    'guard must trace a valid const arrow helper');

  const files = listNonTestJsFiles(ROOT).sort();
  const checkedWithIno = [];
  const violations = [];
  for (const file of files) {
    const source = fs.readFileSync(file, 'utf8');
    if (!source.includes('.ino')) continue;
    const rel = path.relative(ROOT, file).replace(/\\/g, '/');
    checkedWithIno.push(rel);
    violations.push(...findNonBigIntInoViolations(source, rel));
  }

  assert.ok(checkedWithIno.length >= 4, `expected to inspect inventoried .ino files; found ${checkedWithIno.length}`);
  assert.deepEqual(violations, [], `non-bigint .ino stat usage found:\n${violations.join('\n')}`);
});
