#!/usr/bin/env node
'use strict';

// Console shell (#678) and read-only usage adapter (#679): the adapter shows the
// same totals as usage:report, keeps gaps visible, and the loopback shell serves
// it with links out to AgentsView, working whether AgentsView answers or not.
// Run by ci/usage-console.test.js, so `npm run test:usage` covers it.

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const COLLECT = path.join(ROOT, 'telemetry/usage/collect.js');
const AGGREGATE = path.join(ROOT, 'telemetry/usage/aggregate.js');
const CONSOLE = path.join(ROOT, 'telemetry/usage/console.js');
const EXPORT = path.join(ROOT, 'ci/fixtures/676-usage-console/codeburn-export.json');
const TODAY = '2026-12-14';

const adapter = require('../telemetry/usage/console-adapter');
const shell = require('../telemetry/usage/console');

let failed = 0;
function check(condition, message, detail = '') {
  if (condition) console.log(`  PASS ${message}`);
  else { console.error(`  FAIL ${message}${detail ? ` (${detail})` : ''}`); failed++; }
}
const node = (script, args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', env: { ...process.env, HARNESS_USAGE_DIR: '', OPENCODE_DATA_DIR: '', OPENCODE_CONFIG_DIR: '' } });

function get(port, pathname, { method = 'GET', host } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: pathname, method, headers: { host: host || `127.0.0.1:${port}` } }, res => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', c => { body += c; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
    });
    req.on('error', reject);
    req.end();
  });
}
const listen = server => new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
const close = server => new Promise(resolve => server.close(resolve));
const write = (file, body) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, typeof body === 'string' ? body : JSON.stringify(body)); return file; };
function checkShellHtmlHasNoInlineStyles(response, label) {
  const html = response.headers['content-type']?.startsWith('text/html') && response.headers['content-security-policy'] === shell.CSP;
  check(Boolean(html) && !/\bstyle\s*=/i.test(response.body), `${label}: shell HTML with its CSP has no inline style attributes`, response.headers['content-type']);
}
function getWithoutListening(server, pathname) {
  const handler = server.listeners('request')[0];
  return new Promise((resolve, reject) => {
    const response = { status: 0, headers: {}, body: '' };
    const res = {
      headersSent: false,
      writeHead(status, headers) { response.status = status; response.headers = headers; this.headersSent = true; },
      end(body = '') { response.body = body; resolve(response); },
      destroy(err) { reject(err || new Error('response destroyed')); },
    };
    Promise.resolve(handler({ method: 'GET', url: pathname, headers: { host: '127.0.0.1:7431' }, socket: { localPort: 7431 } }, res)).catch(reject);
  });
}

async function main() {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'usage-console-shell-'));
  const usage = path.join(temp, 'usage');
  const base = ['--home', path.join(temp, 'home-a'), '--out', usage, '--today', TODAY, '--timezone', 'UTC'];
  node(COLLECT, [...base, '--device', 'laptop-a', '--codeburn-json', EXPORT, '--no-scan']);
  node(COLLECT, [...base.map(x => (x.endsWith('home-a') ? path.join(temp, 'home-b') : x)), '--device', 'desktop-b', '--codeburn', path.join(temp, 'no-such-codeburn'), '--no-scan']);
  const agg = node(AGGREGATE, ['--in', usage, '--today', TODAY]);
  check(agg.status === 0, 'fixture summary built by usage:report', agg.stderr);
  const summaryFile = path.join(usage, 'usage-summary.json');
  const dashFile = path.join(usage, 'usage-dashboard.html');
  const summary = JSON.parse(fs.readFileSync(summaryFile, 'utf8'));

  // Compact console counts use three significant figures, with the full
  // integer retained separately by the rendered metric element.
  check(typeof shell.compactNumber === 'function', 'console exports the compact count formatter');
  if (typeof shell.compactNumber === 'function') {
    for (const [value, expected] of [[0, '0'], [999, '999'], [1000, '1K'], [1234, '1.23K'], [999950, '1M'],
      [2056822, '2.06M'], [532267875, '532M'], [1.5e9, '1.5B'], ['not a number', '–']]) {
      check(shell.compactNumber(value) === expected, `compact count ${value} renders ${expected}`, shell.compactNumber(value));
    }
  }

  // #679 acceptance: identical totals to usage:report, no double counting, provenance kept.
  const src = adapter.loadSummary(summaryFile);
  const fromHtml = adapter.loadSummary(dashFile);
  check(src.status === 'ok' && fromHtml.status === 'ok', 'adapter reads usage-summary.json and the dashboard\'s embedded copy', `${src.status} ${fromHtml.status} ${src.problems}`);
  for (const w of adapter.WINDOW_KEYS) {
    const m = adapter.buildConsoleModel(src.summary, { window: w });
    const h = adapter.buildConsoleModel(fromHtml.summary, { window: w });
    check(JSON.stringify(m.figures) === JSON.stringify(summary.windows[w].totals) && JSON.stringify(h.figures) === JSON.stringify(m.figures),
      `${w}: console totals equal the report totals`, JSON.stringify({ m: m.figures, r: summary.windows[w].totals }));
    const modelSum = m.models.reduce((n, r) => n + r.calls, 0);
    check(modelSum === m.figures.calls, `${w}: model rows add up to the total, nothing counted twice`);
  }
  const m7 = adapter.buildConsoleModel(src.summary, { window: '7d', now: Date.parse('2026-12-14T12:00:00Z') });
  check(m7.source.id === 'harness-usage' && /codeburn/.test(m7.source.basis) && m7.source.schema === 'harness.usage.summary.v1', 'the model names its source and schema');
  check(m7.state === 'incomplete' && m7.gaps.some(g => g.kind === 'missing' && g.devices.includes('desktop-b')), 'a device without trusted data is a visible gap, not zero');
  check(m7.capabilities.customRange === false && m7.capabilities.sessionDrilldown === false && m7.capabilities.perModelDaily === false, 'unsupported filters are declared off');
  check(adapter.buildConsoleModel(src.summary, { window: 'custom' }).window.key === '7d', 'an unknown window falls back to 7d in the adapter');
  check(m7.source.historical === true, 'an --today summary is marked historical');

  // States: missing, unreadable, schema mismatch, invalid, no data, stale, preserved, timezone, unsupported.
  check(adapter.loadSummary(path.join(temp, 'nope.json')).status === 'missing', 'missing file is reported as missing');
  check(adapter.loadSummary(write(path.join(temp, 'broken.json'), '{"schema":')).status === 'not-json', 'broken JSON is reported');
  check(adapter.loadSummary(write(path.join(temp, 'v9.json'), { ...summary, schema: 'harness.usage.summary.v9' })).status === 'schema-mismatch', 'another schema is refused');
  check(adapter.loadSummary(write(path.join(temp, 'plain.html'), '<html></html>')).status === 'no-embedded-data', 'an html file without embedded data is reported');
  const broken = JSON.parse(JSON.stringify(summary));
  delete broken.windows['30d'].coverage;
  broken.windows.today.totals.cost = 'free';
  const inv = adapter.loadSummary(write(path.join(temp, 'invalid.json'), broken));
  check(inv.status === 'invalid' && inv.problems.includes('windows.30d.coverage') && inv.problems.includes('windows.today.totals.cost'), 'missing or mistyped fields are listed', JSON.stringify(inv.problems));
  // Review P2-1: malformed rows and fields are invalid with their path, never zero or dropped.
  const mutate = fn => { const c = JSON.parse(JSON.stringify(summary)); fn(c); return c; };
  const firstWith = list => summary.windows['30d'][list].length > 0;
  check(firstWith('categories') && firstWith('models'), 'fixture has category and model rows to break');
  const mutations = [
    ['coverage.partial = [null]', c => { c.windows['7d'].coverage.partial = [null]; }, 'windows.7d.coverage.partial[0]'],
    ['categories = [null]', c => { c.windows['7d'].categories = [null]; }, 'windows.7d.categories[0]'],
    ['device without window', c => { delete c.devices[0].window; }, 'devices[0].window'],
    ['partial scan without hosts', c => { c.devices[0].scan = { state: 'partial', window: null }; }, 'devices[0].scan.hosts'],
    ['model without outputTokens', c => { delete c.windows['30d'].models[0].outputTokens; }, 'windows.30d.models[0].outputTokens'],
    ['category costShare not a number', c => { c.windows['30d'].categories[0].costShare = '<b>9</b>'; }, 'windows.30d.categories[0].costShare'],
    ['model costShare not a number', c => { c.windows['30d'].models[0].costShare = 'NaN'; }, 'windows.30d.models[0].costShare'],
    ['preserved data without window', c => { c.devices[0].data = { ...c.devices[0].data, state: 'preserved', asOf: '2026-12-10T00:00:00.000Z', window: null }; }, 'devices[0].data.window'],
    ['unsupported row without host', c => { c.windows.today.coverage.unsupported = [{ device: 'laptop-a', metric: 'mcp' }]; }, 'windows.today.coverage.unsupported[0].host'],
    ['daily row with a text cost', c => { c.daily[0].cost = '1'; }, 'daily[0].cost'],
    ['skipped row without reason', c => { c.skipped = [{ file: 'x.json' }]; }, 'skipped[0].reason'],
    ['no daily series', c => { delete c.daily; }, 'daily'],
    ['today not a calendar day', c => { c.today = '2026-99-99'; }, 'today'],
    ['window day Feb 30', c => { c.windows['7d'].from = '2026-02-30'; }, 'windows.7d.from/to'],
    ['daily row on a day that does not exist', c => { c.daily[0].date = '2026-13-01'; }, 'daily[0].date'],
  ];
  for (const [what, fn, field] of mutations) {
    const r = adapter.loadSummary(write(path.join(temp, `mut-${what.replace(/\W+/g, '-')}.json`), mutate(fn)));
    check(r.status === 'invalid' && r.problems.includes(field), `${what}: invalid, names ${field}`, `${r.status} ${JSON.stringify(r.problems)}`);
  }
  const zero = mutate(c => { const w = c.windows.today; w.coverage.missing = []; w.coverage.complete = true; w.totals = { cost: 0, calls: 0, inputAll: 0, outputTokens: 0 }; w.models = []; });
  const zm = adapter.loadSummary(write(path.join(temp, 'zero.json'), zero));
  check(zm.status === 'ok' && JSON.stringify(adapter.buildConsoleModel(zm.summary, { window: 'today' }).figures) === JSON.stringify({ cost: 0, calls: 0, inputAll: 0, outputTokens: 0 }), 'a genuine zero window stays valid and shows zero');
  const emptyDaily = adapter.loadSummary(write(path.join(temp, 'empty-daily.json'), mutate(c => { c.daily = []; })));
  check(emptyDaily.status === 'ok', 'an empty daily series is valid', JSON.stringify(emptyDaily.problems));
  const allMissing = JSON.parse(JSON.stringify(summary));
  allMissing.windows.today.coverage.missing = allMissing.devices.map(d => d.device);
  const nd = adapter.buildConsoleModel(allMissing, { window: 'today' });
  check(nd.state === 'no-data' && nd.figures === null, 'no trusted data in a window gives no figures, not $0.00');
  check(adapter.buildConsoleModel(summary, { window: '7d', now: Date.parse(summary.generatedAt) + 40 * 3600e3 }).source.stale === true
    && adapter.buildConsoleModel(summary, { window: '7d', now: Date.parse(summary.generatedAt) + 3600e3 }).source.stale === false, 'a summary older than 36h is marked stale');
  const odd = JSON.parse(JSON.stringify(summary));
  odd.devices[0].data = { ...odd.devices[0].data, state: 'preserved', timezoneMismatch: true, timezone: 'Asia/Taipei', asOf: '2026-12-10T00:00:00.000Z' };
  odd.windows['7d'].coverage.unsupported = [{ device: 'laptop-a', host: 'antigravity', metric: 'mcp' }];
  const om = adapter.buildConsoleModel(odd, { window: '7d', displayTimezone: 'UTC' });
  check(om.unsupported.length === 1 && /not counted yet, not zero/.test(om.unsupported[0].text), 'unsupported Antigravity MCP is shown as not counted');
  check(om.dates.aligned === false && /another timezone/.test(om.dates.reason), 'kept data in another timezone stops date hand-over');
  check(adapter.dateAlignment(summary, 'UTC').aligned === true && adapter.dateAlignment(summary, 'Asia/Taipei').aligned === false
    && adapter.dateAlignment({ ...summary, mixedTimezones: true, timezones: ['UTC', 'Asia/Taipei'] }, 'UTC').aligned === false, 'dates align only when both sides cut days in one timezone');

  // #678 shell: options and route templates.
  const bad = [['--agentsview', 'http://example.com:8080'], ['--agentsview', 'file:///tmp/x'], ['--agentsview', 'http://u:p@127.0.0.1:1'], ['--port', '70000'], ['--timezone', 'Mars/Base'], ['--agentsview-routes', 'x.json'], ['--summary']];
  for (const args of bad) check(node(CONSOLE, args).status === 2, `console refuses ${args.join(' ')}`);
  for (const [routes, what] of [[{ routes: { usage: 'https://evil.test/' } }, 'absolute URL'], [{ routes: { usage: '//evil.test/' } }, 'protocol-relative URL'], [{ routes: { usage: '/u?x={token}' } }, 'unknown placeholder'], [{ routes: { shell: '/x' } }, 'unknown section'], [{ routes: { usage: '/javascript:alert(1)' } }, 'scheme-like path']]) { // portability-lint: allow HTTP paths and HTML, not file names
    let threw = false;
    try { shell.validateRoutes(routes); } catch (_) { threw = true; }
    check(threw, `route template rejected: ${what}`);
  }
  check(shell.isLoopbackHost('127.0.0.1') && shell.isLoopbackHost('[::1]') && shell.isLoopbackHost('localhost') && !shell.isLoopbackHost('127.0.0.1.evil.test') && !shell.isLoopbackHost('0.0.0.0'), 'only loopback hosts count as local');
  const av = { base: shell.parseAgentsViewUrl('http://127.0.0.1:9/av'), ...shell.validateRoutes({ agentsviewVersion: '0.51.0', routes: { usage: '/usage?from={from}&to={to}', sessions: '/sessions' } }) }; // portability-lint: allow HTTP paths and HTML, not file names
  const aligned = adapter.buildConsoleModel(summary, { window: '7d', displayTimezone: 'UTC' });
  const linkA = shell.agentsViewLink(av, 'usage', aligned);
  check(linkA.href === `http://127.0.0.1:9/av/usage?from=${aligned.window.from}&to=${aligned.window.to}` && linkA.datesPassed, 'aligned dates are passed under the base path', linkA.href);
  const linkB = shell.agentsViewLink(av, 'usage', adapter.buildConsoleModel(summary, { window: '7d', displayTimezone: 'Asia/Taipei' }));
  check(linkB.href === 'http://127.0.0.1:9/av/usage' && !linkB.datesPassed, 'misaligned dates are dropped from the link', linkB.href);
  check(shell.agentsViewLink(av, 'activity', aligned).href === null, 'a section without a route gets no invented link');
  // Review P2-2: routes stay under the base path.
  for (const tpl of ['/../sessions', '/%2e%2e/sessions', '/%2E%2e/x', '/a/./b', '/a/%2e/b', '/a%2f..%2fb', '/a/%5c../b', '/a/%zz']) {
    let threw = false;
    try { shell.validateRoutes({ routes: { sessions: tpl } }); } catch (_) { threw = true; }
    check(threw, `route template rejected: ${tpl}`); // portability-lint: allow HTTP paths, not file names
  }
  const sneaky = { ...av, routes: { sessions: '/../sessions', usage: '/../usage?from={from}&to={to}' } }; // portability-lint: allow HTTP paths, not file names
  check(shell.agentsViewLink(sneaky, 'sessions', aligned).href === null && shell.agentsViewLink(sneaky, 'usage', aligned).href === null
    && shell.agentsViewLink(sneaky, 'usage', adapter.buildConsoleModel(summary, { window: '7d', displayTimezone: 'Asia/Taipei' })).href === null, 'a link that would leave the base path is not made');
  const rootAv = { base: shell.parseAgentsViewUrl('http://127.0.0.1:9'), ...shell.validateRoutes({ routes: { usage: '/usage?from={from}&to={to}' } }) }; // portability-lint: allow HTTP paths, not file names
  check(shell.agentsViewLink(rootAv, 'usage', aligned).href === `http://127.0.0.1:9/usage?from=${aligned.window.from}&to=${aligned.window.to}`, 'the same route works at the root base path'); // portability-lint: allow HTTP paths, not file names

  // Run the shell request handler without opening a socket. This keeps the
  // CSP/HTML regression and zero-cost witness executable in restricted sandboxes.
  const noListen = shell.createConsoleServer(shell.resolveConfig({ summary: summaryFile, port: 7431, timezone: 'UTC' }));
  const shellCss = await getWithoutListening(noListen, '/console.css');
  check(shellCss.headers['content-type']?.startsWith('text/css') && shellCss.body.includes('.devices{margin-top:12px}'), 'Devices spacing is served by /console.css');
  for (const w of adapter.WINDOW_KEYS) checkShellHtmlHasNoInlineStyles(await getWithoutListening(noListen, `/usage?window=${w}`), `/usage?window=${w} (handler)`); // portability-lint: allow HTTP paths and HTML, not file names
  checkShellHtmlHasNoInlineStyles(await getWithoutListening(noListen, '/agentsview'), '/agentsview (handler)');
  checkShellHtmlHasNoInlineStyles(await getWithoutListening(noListen, '/usage?window=90d'), '400 unknown window (handler)'); // portability-lint: allow HTTP paths and HTML, not file names
  const missingNoListen = shell.createConsoleServer(shell.resolveConfig({ summary: path.join(temp, 'missing.json'), port: 7431, timezone: 'UTC' }));
  checkShellHtmlHasNoInlineStyles(await getWithoutListening(missingNoListen, '/usage?window=7d'), 'missing summary (handler)'); // portability-lint: allow HTTP paths and HTML, not file names
  const invalidNoListenFile = write(path.join(temp, 'invalid-no-listen.json'), mutate(c => { c.windows.today.totals.cost = 'invalid'; }));
  const invalidNoListen = shell.createConsoleServer(shell.resolveConfig({ summary: invalidNoListenFile, port: 7431, timezone: 'UTC' }));
  checkShellHtmlHasNoInlineStyles(await getWithoutListening(invalidNoListen, '/usage?window=7d'), 'invalid summary (handler)'); // portability-lint: allow HTTP paths and HTML, not file names
  const zeroCost = mutate(c => {
    const w = c.windows.today;
    w.coverage.missing = [];
    w.coverage.complete = true;
    w.totals = { cost: 0, calls: 3, inputAll: 0, outputTokens: 0 };
    w.models = [{ provider: 'codex', model: 'local-test-model', calls: 3, inputTokens: 0, outputTokens: 0, reasoningTokens: 0,
      cacheWriteTokens: 0, cacheReadTokens: 0, inputAll: 0, cost: 0, costShare: 0 }];
  });
  const zeroCostServer = shell.createConsoleServer(shell.resolveConfig({ summary: write(path.join(temp, 'zero-cost-local-model.json'), zeroCost), port: 7431, timezone: 'UTC' }));
  const zeroCostPage = await getWithoutListening(zeroCostServer, '/usage?window=today'); // portability-lint: allow HTTP paths and HTML, not file names
  check(zeroCostPage.status === 200 && zeroCostPage.body.includes('local-test-model') && /Calls<\/div><div class="v" title="3">3<\/div>/.test(zeroCostPage.body)
    && zeroCostPage.body.includes('$0.00') && !/No device has trusted token data/.test(zeroCostPage.body),
  'a supported local model with calls and zero cost renders calls and $0.00, not no-data');

  const sevenDayHandler = await getWithoutListening(noListen, '/usage?window=7d'); // portability-lint: allow HTTP paths and HTML, not file names
  check(!sevenDayHandler.body.includes('class="grid2"') && /<div class="tables">[\s\S]*<section class="card table-card"><h2>Models<\/h2>/.test(sevenDayHandler.body),
    'usage tables render in a stacked full-width table container');
  check(/\.tables\{[^}]*grid-template-columns:minmax\(0,1fr\)/.test(shellCss.body)
    && /\.table-card\{[^}]*overflow-x:auto/.test(shellCss.body)
    && /th,td\{[^}]*white-space:nowrap/.test(shellCss.body), 'table cards scroll horizontally and table cells do not wrap');
  const exactTotal = Number(summary.windows['7d'].totals.calls);
  const compactExactTotal = typeof shell.compactNumber === 'function' ? shell.compactNumber(exactTotal) : String(exactTotal);
  check(sevenDayHandler.body.includes(`<div class="v" title="${exactTotal}">${compactExactTotal}</div>`),
    'a compact call total retains its exact integer in the same element');

  const unsupportedSummary = mutate(c => {
    const unsupported = { device: 'laptop-a', host: 'antigravity', metric: 'mcp' };
    c.windows['7d'].coverage.unsupported = [unsupported, unsupported];
  });
  const unsupportedServer = shell.createConsoleServer(shell.resolveConfig({ summary: write(path.join(temp, 'unsupported.json'), unsupportedSummary), port: 7431, timezone: 'UTC' }));
  const unsupportedPage = await getWithoutListening(unsupportedServer, '/usage?window=7d'); // portability-lint: allow HTTP paths and HTML, not file names
  const unsupportedNotices = unsupportedPage.body.match(/not counted yet/gi) || [];
  check(unsupportedNotices.length === 1, 'each unsupported device/host/metric warning appears once', unsupportedPage.body);

  // Shell server: navigation, headers, disconnected and connected AgentsView.
  const deadPort = await (async () => { const s = http.createServer(); const p = await listen(s); await close(s); return p; })();
  const offline = shell.createConsoleServer(shell.resolveConfig({ summary: summaryFile, port: 0, timezone: 'UTC', agentsview: `http://127.0.0.1:${deadPort}`, routesFile: write(path.join(temp, 'routes.json'), { agentsviewVersion: '0.51.0', verified: false, routes: { sessions: '/sessions' } }) }));
  const port = await listen(offline);
  const root = await get(port, '/');
  check(root.status === 302 && root.headers.location === '/usage?window=7d', '/ redirects to the 7-day usage view'); // portability-lint: allow HTTP paths and HTML, not file names
  for (const w of adapter.WINDOW_KEYS) {
    const r = await get(port, `/usage?window=${w}`); // portability-lint: allow HTTP paths and HTML, not file names
    const t = summary.windows[w].totals;
    check(r.status === 200 && r.body.includes(`$${t.cost.toFixed(2)}`)
      && r.body.includes(`title="${Number(t.calls)}"`)
      && r.body.includes(`>${typeof shell.compactNumber === 'function' ? shell.compactNumber(Number(t.calls)) : Number(t.calls).toLocaleString('en-US')}<`),
    `/usage?window=${w} shows compact and exact report call totals (direct URL)`);
    check(r.body.includes(`href="/agentsview?window=${w}"`), `${w}: the AgentsView tab keeps the window`); // portability-lint: allow HTTP paths and HTML, not file names
    checkShellHtmlHasNoInlineStyles(r, `/usage?window=${w}`);
  }
  const u7 = await get(port, '/usage?window=7d'); // portability-lint: allow HTTP paths and HTML, not file names
  check(/Source: Harness usage report/.test(u7.body) && /never added to it/.test(u7.body), 'the panel names its source and says it is not summed with AgentsView');
  check(/desktop-b/.test(u7.body) && /left out, not zero/.test(u7.body), 'the panel shows the missing device');
  check(/historical view/.test(u7.body), 'the panel shows the historical view');
  check(u7.headers['content-security-policy'] === shell.CSP && /default-src 'none'/.test(shell.CSP) && !/script-src/.test(shell.CSP) && u7.headers['x-frame-options'] === 'DENY' && u7.headers['cache-control'] === 'no-store', 'shell pages carry a no-script CSP and no framing');
  check(!/<script/i.test(u7.body) && !/(src|href)\s*=\s*["']?(https?:)?\/\//i.test(u7.body), 'the usage panel has no scripts and no off-machine references');
  const badWindow = await get(port, '/usage?window=90d'); // portability-lint: allow HTTP paths and HTML, not file names
  check(badWindow.status === 400, 'an unsupported window is refused, not guessed');
  checkShellHtmlHasNoInlineStyles(badWindow, '400 unknown window');
  const avPage = await get(port, '/agentsview?window=30d'); // portability-lint: allow HTTP paths and HTML, not file names
  checkShellHtmlHasNoInlineStyles(avPage, '/agentsview');
  check(avPage.status === 200 && /Disconnected/.test(avPage.body) && /not reachable/.test(avPage.body), 'AgentsView down: the shell says so and still answers');
  check(avPage.body.includes(`href="http://127.0.0.1:${deadPort}/sessions"`) && /Usage: deep link not set/.test(avPage.body) && /not yet checked/.test(avPage.body), 'configured links are external, missing ones are not invented, unchecked routes are flagged'); // portability-lint: allow HTTP paths and HTML, not file names
  check(/rel="noopener noreferrer"/.test(avPage.body) && /target="_blank"/.test(avPage.body), 'AgentsView opens in its own tab without a referrer');
  const health = JSON.parse((await get(port, '/healthz')).body);
  check(health.summary === 'ok' && health.agentsview === 'unreachable', 'health reports summary and AgentsView state', JSON.stringify(health));
  const dash = await get(port, '/dashboard');
  check(dash.status === 200 && dash.body.includes('id="usage-data"') && /default-src 'none'/.test(dash.headers['content-security-policy']), 'the offline dashboard is served from the same summary');
  check((await get(port, '/usage', { method: 'POST' })).status === 405 && (await get(port, '/usage', { method: 'DELETE' })).headers.allow === 'GET, HEAD', 'the shell is read-only');
  check((await get(port, '/usage', { host: `evil.test:${port}` })).status === 421 && (await get(port, '/usage', { host: 'localhost:1' })).status === 421, 'foreign Host headers are refused');
  check((await get(port, '/usage', { host: `localhost:${port}` })).status === 200, 'localhost is accepted');
  const head = await get(port, '/usage?window=7d', { method: 'HEAD' }); // portability-lint: allow HTTP paths and HTML, not file names
  check(head.status === 200 && head.body === '', 'HEAD answers without a body');
  check((await get(port, '/nope')).status === 404, 'unknown paths are 404');
  await close(offline);

  // Source unavailable: the shell keeps working and shows no figures.
  const noSrc = shell.createConsoleServer(shell.resolveConfig({ summary: path.join(temp, 'missing.json'), port: 0, timezone: 'UTC' }));
  const p2 = await listen(noSrc);
  const empty = await get(p2, '/usage?window=7d'); // portability-lint: allow HTTP paths and HTML, not file names
  check(empty.status === 200 && /No usage summary yet/.test(empty.body) && !/\$0\.00/.test(empty.body), 'a missing summary is explained, never shown as $0.00');
  checkShellHtmlHasNoInlineStyles(empty, 'missing summary');
  const noAv = await get(p2, '/agentsview');
  check(noAv.status === 200 && /not configured/.test(noAv.body), 'AgentsView not configured is explained');
  check((await get(p2, '/dashboard')).status === 404, 'no dashboard without a summary');
  const badSchema = shell.createConsoleServer(shell.resolveConfig({ summary: path.join(temp, 'v9.json'), port: 0, timezone: 'UTC' }));
  const p3 = await listen(badSchema);
  check(/format this console does not support/.test((await get(p3, '/usage')).body), 'a schema mismatch is explained on the page');
  await close(noSrc);
  await close(badSchema);

  // An invalid summary: diagnostics instead of a 500, AgentsView links still work.
  const fakeAv = http.createServer((req, res) => { res.writeHead(200); res.end(); });
  const fakeAvPort = await listen(fakeAv);
  const invFile = path.join(temp, 'mut-coverage-partial-null-.json');
  const invalidSrv = shell.createConsoleServer(shell.resolveConfig({ summary: invFile, port: 0, timezone: 'UTC', agentsview: `http://127.0.0.1:${fakeAvPort}/av/`, routesFile: write(path.join(temp, 'routes3.json'), { routes: { usage: '/usage?from={from}&to={to}', sessions: '/sessions' } }) })); // portability-lint: allow HTTP paths and HTML, not file names
  const p5 = await listen(invalidSrv);
  check(JSON.parse((await get(p5, '/healthz')).body).summary === 'invalid', 'health reports an invalid summary');
  const iu = await get(p5, '/usage?window=7d'); // portability-lint: allow HTTP paths and HTML, not file names
  check(iu.status === 200 && /missing fields this console needs/.test(iu.body) && /coverage\.partial\[0\]/.test(iu.body) && !/NaN/.test(iu.body), 'an invalid summary shows a diagnostic with the field, not a 500 or NaN');
  checkShellHtmlHasNoInlineStyles(iu, 'invalid summary');
  const ia = await get(p5, '/agentsview?window=7d'); // portability-lint: allow HTTP paths and HTML, not file names
  check(ia.status === 200 && ia.body.includes(`href="http://127.0.0.1:${fakeAvPort}/av/usage"`) && ia.body.includes(`href="http://127.0.0.1:${fakeAvPort}/av/sessions"`) && /no dates are handed over/.test(ia.body), 'AgentsView links still work, without dates'); // portability-lint: allow HTTP paths and HTML, not file names
  const idash = await get(p5, '/dashboard');
  check(idash.status === 404 && /missing fields this console needs/.test(idash.body), 'the dashboard gives a controlled source error');
  await close(invalidSrv);
  const sinkSrv = shell.createConsoleServer(shell.resolveConfig({ summary: path.join(temp, 'mut-category-costShare-not-a-number.json'), port: 0, timezone: 'UTC' }));
  const p6 = await listen(sinkSrv);
  const sd = await get(p6, '/dashboard');
  check(sd.status === 404 && !sd.body.includes('<b>9</b>'), 'a malformed display value never reaches the dashboard HTML');
  await close(sinkSrv);
  for (const [file, what] of [['mut-no-daily-series.json', 'no daily series'], ['mut-today-not-a-calendar-day.json', 'an impossible today']]) {
    const srv = shell.createConsoleServer(shell.resolveConfig({ summary: path.join(temp, file), port: 0, timezone: 'UTC', agentsview: `http://127.0.0.1:${fakeAvPort}/av/`, routesFile: path.join(temp, 'routes3.json') }));
    const pp = await listen(srv);
    const d = await get(pp, '/dashboard');
    const a = await get(pp, '/agentsview?window=7d'); // portability-lint: allow HTTP paths, not file names
    check(d.status === 404 && /missing fields this console needs/.test(d.body) && a.status === 200 && a.body.includes(`/av/sessions"`), `${what}: controlled dashboard error, AgentsView links unaffected`);
    await close(srv);
  }
  await close(fakeAv);

  // AgentsView answering: reachable, dates handed over in the same timezone.
  const fake = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end('<html></html>'); });
  const fakePort = await listen(fake);
  const online = shell.createConsoleServer(shell.resolveConfig({ summary: summaryFile, port: 0, timezone: 'UTC', agentsview: `http://localhost:${fakePort}/`, routesFile: write(path.join(temp, 'routes2.json'), { verified: true, routes: { usage: '/usage?from={from}&to={to}' } }) })); // portability-lint: allow HTTP paths and HTML, not file names
  const p4 = await listen(online);
  const on = await get(p4, '/agentsview?window=7d'); // portability-lint: allow HTTP paths and HTML, not file names
  check(/answering at/.test(on.body) && !/Disconnected/.test(on.body) && on.body.includes(`/usage?from=${summary.windows['7d'].from}&amp;to=${summary.windows['7d'].to}`) && /handed over as UTC days/.test(on.body), 'AgentsView up: reachable, with the window\'s dates in its link'); // portability-lint: allow HTTP paths and HTML, not file names
  check(JSON.parse((await get(p4, '/healthz')).body).agentsview === 'reachable', 'health reports AgentsView reachable');
  await close(online);
  await close(fake);

  // The CLI starts, prints its loopback URL and stops on SIGTERM.
  const cli = await new Promise(resolve => {
    const { spawn } = require('child_process');
    const child = spawn(process.execPath, [CONSOLE, '--summary', summaryFile, '--port', '0'], { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    const timer = setTimeout(() => child.kill('SIGKILL'), 30000);
    child.stdout.on('data', d => { out += d; if (/http:\/\/127\.0\.0\.1:\d+\//.test(out) && /read-only/.test(out)) child.kill('SIGTERM'); });
    child.on('exit', code => { clearTimeout(timer); resolve({ code, out }); });
  });
  check(/http:\/\/127\.0\.0\.1:\d+\/usage\?window=7d/.test(cli.out) && /read-only/.test(cli.out), 'the CLI listens on 127.0.0.1 and says it is read-only', cli.out);

  fs.rmSync(temp, { recursive: true, force: true });
  if (failed) { console.error(`\n${failed} console shell check(s) failed`); process.exit(1); }
  console.log('\nAll console shell checks passed');
}

main().catch(err => { console.error(err); process.exit(1); });
