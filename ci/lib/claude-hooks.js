'use strict';
// hooks-run.js runs several scripts of an event in one process. For a test of one script this gives each of them
// its own registration again; ci/hooks-run-behavior.test.js proves that both ways say and store the same.
const fs = require('node:fs');
const path = require('node:path');
const { BUNDLES } = require('../../hooks/scripts/hooks-run');

const FLAGGED = new Set(['workflow-remind', 'stage-contract-check']);

function expand(hooks) {
  return Object.fromEntries(Object.entries(hooks).map(([event, groups]) => [event, groups.flatMap(group =>
    !group.hooks[0].command.includes('/hooks-run.js"') ? [group] : BUNDLES[event].map(({ id, script, tools }) => ({
      ...(tools && { matcher: tools.join('|') }),
      hooks: [{ type: 'command', command: `node "\${CLAUDE_PLUGIN_ROOT}/hooks/scripts/${script}.js"${FLAGGED.has(script) ? ' --claude' : ''}` }],
      id,
    })))]));
}

const claudeHooks = () => expand(JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'hooks', 'hooks.json'), 'utf8')).hooks);

module.exports = { claudeHooks, expand };
