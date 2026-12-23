'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const {
  buildSnapshot,
  reconstruct,
  verifySnapshot
} = require('../skills/workflow/harness-everything/scripts/dispatch-experience-load.js');

const modulePath = path.resolve(__dirname, '../skills/workflow/harness-everything/scripts/dispatch-experience-load.js');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dispatch-ledger-test-'));

function writeLedger(dir, files) {
  fs.mkdirSync(dir, { recursive: true });
  for (const [name, bytes] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), bytes);
}

function runCli(...args) {
  return spawnSync(process.execPath, [modulePath, ...args], { maxBuffer: 2 * 1024 * 1024 });
}

function capturePage(snapshotDir, page) {
  const result = runCli('page', snapshotDir, page.id);
  assert.equal(result.status, 0, `page ${page.id} should be readable: ${result.stderr}`);
  const output = result.stdout;
  const headerEnd = output.indexOf(0x0a);
  assert.notEqual(headerEnd, -1, `page ${page.id} should have a header line`);
  const headerText = output.subarray(0, headerEnd).toString('utf8');
  const headerMatch = headerText.match(new RegExp(`^PAGE ${page.id} BEGIN ([a-f0-9]{32})$`));
  assert.ok(headerMatch, `page ${page.id} header should name the page and carry its read marker`);
  const header = output.subarray(0, headerEnd + 1);
  const ending = Buffer.from(`\nPAGE ${page.id} END ${headerMatch[1]}\n`);
  const endAt = output.indexOf(ending, header.length);
  assert.notEqual(endAt, -1, `page ${page.id} should include its end marker`);
  assert.equal(endAt, header.length + page.byteLength, `page ${page.id} end marker follows the full payload`);
  return { output, payload: output.subarray(header.length, endAt), ending };
}

function assertFilesEqual(actual, expected) {
  assert.deepEqual([...actual.keys()], Object.keys(expected));
  for (const [name, bytes] of Object.entries(expected)) assert.ok(actual.get(name).equals(bytes), `${name} should reconstruct byte for byte`);
}

try {
  const ledgerDir = path.join(root, 'ledger');
  const snapshotDir = path.join(root, 'snapshot');
  const expectedFiles = {
    'README.md': Buffer.from('ledger\n'),
    'E-0002.md': Buffer.from('12345678'),
    'E-0001.md': Buffer.from('甲乙丙丁戊己庚辛壬癸'),
    'ignored.txt': Buffer.from('not part of the ledger')
  };
  writeLedger(ledgerDir, expectedFiles);

  const manifest = buildSnapshot(ledgerDir, snapshotDir, { pageBytes: 8 });
  assert.deepEqual(manifest.files.map(file => file.path), ['README.md', 'E-0001.md', 'E-0002.md']);
  assert.equal(manifest.pageBytes, 8);
  assert.ok(manifest.pages.every(page => page.byteLength <= 8));
  assert.ok(manifest.pages.some(page => page.byteLength === 8), 'an exact-limit page should be complete');
  assert.ok(manifest.pages.some(page => page.filePath === 'E-0001.md' && page.byteLength < 8), 'the oversized multibyte record should end with a short page');
  for (const page of manifest.pages) {
    const bytes = fs.readFileSync(path.join(snapshotDir, 'pages', `${page.id}.bin`));
    assert.ok(Buffer.from(bytes.toString('utf8'), 'utf8').equals(bytes), `${page.id} must not split a UTF-8 character`);
  }
  assertFilesEqual(reconstruct(snapshotDir), {
    'README.md': expectedFiles['README.md'],
    'E-0001.md': expectedFiles['E-0001.md'],
    'E-0002.md': expectedFiles['E-0002.md']
  });

  const smallPage = manifest.pages[0];
  const completeRead = capturePage(snapshotDir, smallPage);
  assert.ok(completeRead.output.includes(completeRead.ending), 'the uncapped read is the positive end-marker control');
  const truncatedRead = completeRead.output.subarray(0, completeRead.output.length - completeRead.ending.length);
  assert.ok(!truncatedRead.includes(completeRead.ending), 'a read capped below its end has no end marker');
  assert.ok(completeRead.payload.equals(fs.readFileSync(path.join(snapshotDir, 'pages', `${smallPage.id}.bin`))));

  const markerTextDir = path.join(root, 'marker-text-ledger');
  const markerTextSnapshot = path.join(root, 'marker-text-snapshot');
  writeLedger(markerTextDir, { 'README.md': Buffer.from('before PAGE page-000001 END after payload') });
  const markerTextManifest = buildSnapshot(markerTextDir, markerTextSnapshot, { pageBytes: 128 });
  const markerTextPage = markerTextManifest.pages[0];
  const markerTextRead = capturePage(markerTextSnapshot, markerTextPage);
  const payloadMarkerAt = markerTextRead.output.indexOf(Buffer.from('PAGE page-000001 END'));
  assert.ok(payloadMarkerAt > 0, 'fixture contains the old literal end-marker text inside the payload');
  assert.ok(payloadMarkerAt < markerTextRead.output.indexOf(markerTextRead.ending), 'payload text precedes the actual end marker');
  assert.ok(!markerTextRead.output.subarray(0, payloadMarkerAt + Buffer.byteLength('PAGE page-000001 END')).includes(markerTextRead.ending), 'a cap after marker-like payload text is still detectably incomplete');

  assert.deepEqual(verifySnapshot(snapshotDir), { pageCount: manifest.pages.length, fileCount: 3 });
  const missingPage = manifest.pages[1];
  const missingPath = path.join(snapshotDir, 'pages', `${missingPage.id}.bin`);
  const originalMissingBytes = fs.readFileSync(missingPath);
  fs.unlinkSync(missingPath);
  assert.throws(() => verifySnapshot(snapshotDir), new RegExp(`Snapshot page ${missingPage.id} is missing`));
  fs.writeFileSync(missingPath, originalMissingBytes);
  fs.writeFileSync(missingPath, Buffer.from('corrupt'));
  assert.throws(() => verifySnapshot(snapshotDir), new RegExp(`Snapshot page ${missingPage.id} is corrupt`));
  fs.writeFileSync(missingPath, originalMissingBytes);
  verifySnapshot(snapshotDir);

  const manifestPath = path.join(snapshotDir, 'manifest.json');
  const completeManifestText = fs.readFileSync(manifestPath, 'utf8');
  const incompleteManifest = JSON.parse(completeManifestText);
  const multibyteFile = incompleteManifest.files.find(file => file.path === 'E-0001.md');
  multibyteFile.pageIds.pop();
  fs.writeFileSync(manifestPath, `${JSON.stringify(incompleteManifest, null, 2)}\n`);
  assert.throws(() => verifySnapshot(snapshotDir), /Ledger file E-0001\.md does not match its declared byte length or hash/);
  fs.writeFileSync(manifestPath, completeManifestText);
  verifySnapshot(snapshotDir);

  const largeDir = path.join(root, 'large-ledger');
  const largeSnapshot = path.join(root, 'large-snapshot');
  const middleMarker = 'LEDGER-MIDDLE-MARKER';
  const lastMarker = 'LEDGER-LAST-RECORD-MARKER';
  const largeFiles = {
    'README.md': Buffer.from(`# Ledger\n${'a'.repeat(36 * 1024)}\n`),
    'E-0001.md': Buffer.from(`E-0001\n${'b'.repeat(118 * 1024)}${middleMarker}\n`),
    'E-0002.md': Buffer.from(`E-0002\n${'c'.repeat(150 * 1024)}${lastMarker}\n`)
  };
  writeLedger(largeDir, largeFiles);
  const fullLedger = Buffer.concat(Object.values(largeFiles));
  const toolOutputCap = 192 * 1024;
  const cappedSingleRead = fullLedger.subarray(0, toolOutputCap);
  assert.ok(cappedSingleRead.includes(Buffer.from(middleMarker)), 'the capped single-read control reaches the middle-record marker');
  assert.ok(!cappedSingleRead.includes(Buffer.from(lastMarker)), 'the capped single-read control loses the last-record marker');

  const largeManifest = buildSnapshot(largeDir, largeSnapshot);
  assert.ok(largeManifest.pages.reduce((sum, page) => sum + page.byteLength, 0) > 300 * 1024);
  const cliFiles = new Map();
  const pageMap = new Map(largeManifest.pages.map(page => [page.id, page]));
  for (const file of largeManifest.files) {
    const chunks = [];
    for (const id of file.pageIds) {
      const page = pageMap.get(id);
      const read = capturePage(largeSnapshot, page);
      chunks.push(read.payload);
      assert.ok(read.output.includes(read.ending), `page ${id} has a matching full-read end marker`);
    }
    cliFiles.set(file.path, Buffer.concat(chunks));
  }
  assertFilesEqual(cliFiles, largeFiles);
  const delivered = Buffer.concat([...cliFiles.values()]);
  assert.ok(delivered.includes(Buffer.from(middleMarker)));
  assert.ok(delivered.includes(Buffer.from(lastMarker)));
  verifySnapshot(largeSnapshot);

  const noLedgerOutput = path.join(root, 'no-ledger-snapshot');
  assert.equal(buildSnapshot(path.join(root, 'absent-ledger'), noLedgerOutput), null);
  assert.equal(fs.existsSync(noLedgerOutput), false, 'an absent ledger writes no snapshot files');

  const unreadableDir = path.join(root, 'unreadable-ledger');
  const unreadablePath = path.join(unreadableDir, 'E-0009.md');
  writeLedger(unreadableDir, { 'E-0009.md': Buffer.from('private record') });
  const unreadableOutput = path.join(root, 'unreadable-snapshot');
  const originalReadFileSync = fs.readFileSync;
  fs.readFileSync = function readFileSyncWithInjectedPermissionFailure(file, ...args) {
    if (path.resolve(file) === unreadablePath) {
      const error = new Error('EACCES: permission denied by unreadable-record fixture');
      error.code = 'EACCES';
      throw error;
    }
    return originalReadFileSync.call(this, file, ...args);
  };
  try {
    assert.throws(() => buildSnapshot(unreadableDir, unreadableOutput), error =>
      error.message.includes('Cannot read ledger file') && error.message.includes('E-0009.md') && error.message.includes('EACCES'));
    assert.equal(fs.existsSync(unreadableOutput), false, 'an unreadable source writes no snapshot files');
  } finally {
    fs.readFileSync = originalReadFileSync;
  }

  process.stdout.write(`dispatch-experience-load mechanism: ${manifest.files.length} small files, ${largeManifest.pages.length} large pages verified\n`);
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
