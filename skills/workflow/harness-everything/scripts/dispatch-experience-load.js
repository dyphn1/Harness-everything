'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { once } = require('node:events');

// shortcut: G32 must measure the Codex read-path ceiling before changing this default.
const DEFAULT_PAGE_BYTES = 32 * 1024;
const MANIFEST_NAME = 'manifest.json';

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

function readManifest(snapshotDir) {
  const manifestPath = path.join(snapshotDir, MANIFEST_NAME);
  let text;
  try {
    text = fs.readFileSync(manifestPath, 'utf8');
  } catch (error) {
    throw new Error(`Cannot read ledger snapshot manifest ${manifestPath}: ${error.message}`);
  }
  try {
    const manifest = JSON.parse(text);
    if (manifest?.schemaVersion !== 1 || !Array.isArray(manifest.files) || !Array.isArray(manifest.pages)) {
      throw new Error('expected schemaVersion 1 with files and pages arrays');
    }
    return manifest;
  } catch (error) {
    throw new Error(`Invalid ledger snapshot manifest ${manifestPath}: ${error.message}`);
  }
}

function assertPageRecord(page) {
  if (!page || !/^page-\d{6,}$/.test(page.id) ||
      !Number.isSafeInteger(page.startByte) || !Number.isSafeInteger(page.endByte) ||
      !Number.isSafeInteger(page.byteLength) || page.startByte < 0 ||
      page.endByte < page.startByte || page.byteLength !== page.endByte - page.startByte ||
      !/^[a-f0-9]{64}$/.test(page.sha256)) {
    throw new Error(`Invalid ledger page entry: ${page?.id ?? '(missing id)'}`);
  }
}

function loadPage(snapshotDir, page) {
  assertPageRecord(page);
  const pagePath = path.join(snapshotDir, 'pages', `${page.id}.bin`);
  let bytes;
  try {
    bytes = fs.readFileSync(pagePath);
  } catch (error) {
    const state = error.code === 'ENOENT' ? 'is missing' : 'is unreadable';
    throw new Error(`Snapshot page ${page.id} ${state}: ${error.message}`);
  }
  if (bytes.length !== page.byteLength || sha256(bytes) !== page.sha256) {
    throw new Error(`Snapshot page ${page.id} is corrupt`);
  }
  return bytes;
}

function validateManifestPages(manifest) {
  const byId = new Map();
  for (const page of manifest.pages) {
    assertPageRecord(page);
    if (byId.has(page.id)) throw new Error(`Duplicate ledger page id ${page.id}`);
    byId.set(page.id, page);
  }
  for (const file of manifest.files) {
    if (!file || typeof file.path !== 'string' || path.basename(file.path) !== file.path ||
        !Number.isSafeInteger(file.byteLength) || file.byteLength < 0 ||
        !/^[a-f0-9]{64}$/.test(file.sha256) || !Array.isArray(file.pageIds)) {
      throw new Error(`Invalid ledger file entry: ${file?.path ?? '(missing path)'}`);
    }
    for (const id of file.pageIds) {
      const page = byId.get(id);
      if (!page) throw new Error(`Snapshot page ${id} is missing from the manifest`);
      if (page.filePath !== file.path) throw new Error(`Snapshot page ${id} has the wrong source file`);
    }
  }
  return byId;
}

function inventoryFiles(ledgerDir) {
  let names;
  try {
    names = fs.readdirSync(ledgerDir);
  } catch (error) {
    throw new Error(`Cannot read ledger directory ${ledgerDir}: ${error.message}`);
  }
  const selected = [];
  if (names.includes('README.md')) selected.push('README.md');
  selected.push(...names.filter(name => /^E-.*\.md$/.test(name)).sort((a, b) => a < b ? -1 : a > b ? 1 : 0));
  return selected;
}

function splitAtUtf8Boundary(bytes, start, maxBytes) {
  let end = Math.min(start + maxBytes, bytes.length);
  if (end < bytes.length) {
    while (end > start && (bytes[end] & 0xc0) === 0x80) end -= 1;
  }
  if (end === start) throw new RangeError('pageBytes is too small for the next UTF-8 character');
  return end;
}

function buildSnapshot(ledgerDir, outDir, { pageBytes = DEFAULT_PAGE_BYTES } = {}) {
  if (!Number.isSafeInteger(pageBytes) || pageBytes < 4) {
    throw new RangeError('pageBytes must be an integer of at least 4');
  }
  if (!fs.existsSync(ledgerDir)) return null;
  let stat;
  try {
    stat = fs.statSync(ledgerDir);
  } catch (error) {
    throw new Error(`Cannot read ledger directory ${ledgerDir}: ${error.message}`);
  }
  if (!stat.isDirectory()) throw new Error(`Ledger path is not a directory: ${ledgerDir}`);

  const files = [];
  for (const name of inventoryFiles(ledgerDir)) {
    const filePath = path.join(ledgerDir, name);
    let bytes;
    try {
      bytes = fs.readFileSync(filePath);
    } catch (error) {
      throw new Error(`Cannot read ledger file ${filePath}: ${error.message}`);
    }
    if (!Buffer.from(bytes.toString('utf8'), 'utf8').equals(bytes)) {
      throw new Error(`Cannot read ledger file ${filePath}: content is not valid UTF-8`);
    }
    files.push({ path: name, bytes });
  }

  let outExists = fs.existsSync(outDir);
  if (outExists) {
    let entries;
    try {
      entries = fs.readdirSync(outDir);
    } catch (error) {
      throw new Error(`Cannot read snapshot output directory ${outDir}: ${error.message}`);
    }
    if (entries.length !== 0) throw new Error(`Snapshot output directory is not empty: ${outDir}`);
  } else {
    fs.mkdirSync(outDir, { recursive: true });
  }
  const pagesDir = path.join(outDir, 'pages');
  fs.mkdirSync(pagesDir);

  const manifest = { schemaVersion: 1, pageBytes, files: [], pages: [] };
  let pageNumber = 0;
  for (const file of files) {
    const pageIds = [];
    let startByte = 0;
    do {
      const endByte = file.bytes.length === 0 ? 0 : splitAtUtf8Boundary(file.bytes, startByte, pageBytes);
      const pageBytesBuffer = file.bytes.subarray(startByte, endByte);
      const id = `page-${String(++pageNumber).padStart(6, '0')}`;
      fs.writeFileSync(path.join(pagesDir, `${id}.bin`), pageBytesBuffer);
      pageIds.push(id);
      manifest.pages.push({
        id,
        filePath: file.path,
        startByte,
        endByte,
        byteLength: pageBytesBuffer.length,
        sha256: sha256(pageBytesBuffer)
      });
      startByte = endByte;
    } while (startByte < file.bytes.length);
    manifest.files.push({ path: file.path, sha256: sha256(file.bytes), byteLength: file.bytes.length, pageIds });
  }

  fs.writeFileSync(path.join(outDir, MANIFEST_NAME), `${JSON.stringify(manifest, null, 2)}\n`);
  return manifest;
}

function verifySnapshot(snapshotDir) {
  const manifest = readManifest(snapshotDir);
  const pagesById = validateManifestPages(manifest);
  const pageBytesById = new Map();
  for (const page of manifest.pages) pageBytesById.set(page.id, loadPage(snapshotDir, page));
  const referencedPageIds = new Set();
  for (const file of manifest.files) {
    if (file.pageIds.length === 0) throw new Error(`Ledger file ${file.path} has no pages`);
    let expectedStart = 0;
    let byteLength = 0;
    const digest = crypto.createHash('sha256');
    for (const id of file.pageIds) {
      const page = pagesById.get(id);
      if (!page) throw new Error(`Snapshot page ${id} is missing from the manifest`);
      if (referencedPageIds.has(id)) throw new Error(`Snapshot page ${id} is referenced more than once`);
      referencedPageIds.add(id);
      if (page.filePath !== file.path || page.startByte !== expectedStart) {
        throw new Error(`Ledger file ${file.path} has a page-boundary gap at ${id}`);
      }
      const bytes = pageBytesById.get(id);
      digest.update(bytes);
      byteLength += bytes.length;
      expectedStart = page.endByte;
    }
    if (byteLength !== file.byteLength || digest.digest('hex') !== file.sha256) {
      throw new Error(`Ledger file ${file.path} does not match its declared byte length or hash`);
    }
  }
  for (const page of manifest.pages) {
    if (!referencedPageIds.has(page.id)) throw new Error(`Snapshot page ${page.id} is not referenced by a ledger file`);
  }
  return { pageCount: manifest.pages.length, fileCount: manifest.files.length };
}

function readPage(snapshotDir, pageId) {
  const manifest = readManifest(snapshotDir);
  const pagesById = validateManifestPages(manifest);
  const page = pagesById.get(pageId);
  if (!page) throw new Error(`Snapshot page ${pageId} is not in the manifest`);
  return loadPage(snapshotDir, page);
}

function reconstruct(snapshotDir) {
  const manifest = readManifest(snapshotDir);
  verifySnapshot(snapshotDir);
  const pagesById = new Map(manifest.pages.map(page => [page.id, page]));
  const rebuilt = new Map();
  for (const file of manifest.files) {
    const chunks = [];
    let expectedStart = 0;
    for (const id of file.pageIds) {
      const page = pagesById.get(id);
      if (page.filePath !== file.path || page.startByte !== expectedStart) {
        throw new Error(`Ledger file ${file.path} has a page-boundary gap at ${id}`);
      }
      chunks.push(loadPage(snapshotDir, page));
      expectedStart = page.endByte;
    }
    const bytes = Buffer.concat(chunks);
    if (bytes.length !== file.byteLength || sha256(bytes) !== file.sha256) {
      throw new Error(`Reconstructed ledger file ${file.path} does not match its manifest`);
    }
    rebuilt.set(file.path, bytes);
  }
  return rebuilt;
}

async function writeChunk(stream, bytes) {
  if (!stream.write(bytes)) await once(stream, 'drain');
}

async function printPage(snapshotDir, pageId) {
  const bytes = readPage(snapshotDir, pageId);
  let markerNonce;
  do {
    markerNonce = crypto.randomBytes(16).toString('hex');
  } while (bytes.includes(Buffer.from(markerNonce, 'ascii')));
  await writeChunk(process.stdout, Buffer.from(`PAGE ${pageId} BEGIN ${markerNonce}\n`, 'utf8'));
  await writeChunk(process.stdout, bytes);
  await writeChunk(process.stdout, Buffer.from(`\nPAGE ${pageId} END ${markerNonce}\n`, 'utf8'));
}

async function main(argv) {
  const [command, snapshotDir, pageId] = argv;
  if (command === 'page' && snapshotDir && pageId) {
    await printPage(snapshotDir, pageId);
    return;
  }
  if (command === 'verify' && snapshotDir && !pageId) {
    const result = verifySnapshot(snapshotDir);
    process.stdout.write(`Verified ${result.pageCount} pages across ${result.fileCount} files\n`);
    return;
  }
  process.stderr.write('Usage: node dispatch-experience-load.js page <snapshotDir> <pageId> | verify <snapshotDir>\n');
  process.exitCode = 2;
}

if (require.main === module) {
  main(process.argv.slice(2)).catch(error => {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  });
}

module.exports = {
  DEFAULT_PAGE_BYTES,
  buildSnapshot,
  readPage,
  reconstruct,
  verifySnapshot
};
