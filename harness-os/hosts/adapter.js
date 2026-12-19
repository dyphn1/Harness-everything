'use strict';

// Host adapter contract. A host is anything that runs a model against a repo (Claude Code, Codex,
// Cursor, OpenCode) plus `git`, the floor they all share. An adapter does two things only:
//   normalize(payload, ctx) -> event partials (content-free, see recorder/event.js)
//   deliver(card, ctx)      -> { delivered: boolean, stdout } — and must say false when the host
//                              cannot show the model the message (problem P6: exit-0 stderr is
//                              invisible)
//   channelFor(hook)        -> 'context' | 'stop-block' | null: which channel, if any, a hook event
//                              has on this host. The runtime never writes a card to a hook with none.
// Behaviour lives in SOP specs and the controller, never in an adapter.

const { HOSTS } = require('../core/enums');
const { ContractError } = require('../core/errors');

function defineAdapter(adapter) {
  const errors = [];
  if (!HOSTS.includes(adapter.name)) errors.push(`unknown host ${adapter.name}`);
  for (const fn of ['normalize', 'deliver', 'channelFor']) if (typeof adapter[fn] !== 'function') errors.push(`${adapter.name}: missing ${fn}()`);
  if (!Array.isArray(adapter.capabilities)) errors.push(`${adapter.name}: capabilities must be an array`);
  if (errors.length) throw new ContractError('invalid host adapter', errors);
  return Object.freeze(adapter);
}

// Capability vocabulary used by the compiler to pick delivery channels per host.
const CAPABILITIES = Object.freeze([
  'post-tool-events',   // host reports tool calls after they run
  'pre-tool-block',     // host can block a tool call before it runs
  'turn-context',       // host can inject text the model will read this turn
  'stop-block',         // host can refuse to end a turn
  'git',                // host works in a git repository (all of them)
]);

module.exports = { defineAdapter, CAPABILITIES };
