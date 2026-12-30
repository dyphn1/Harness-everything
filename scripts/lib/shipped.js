'use strict';
// What Harness wrote into files that it shares with the user, in every version. Install, update and
// uninstall change or remove only an exact match; a name that merely looks like ours proves nothing.
// Add to these lists when a hook script or the guidance text changes, and never remove an entry
// (ci/hosts-installer-own-content-security.test.js compares them with the current files).
const crypto = require('crypto');

const HOOK_SCRIPTS = new Set([
  'action-gate', 'atomic-commit-check', 'boundary-guard', 'change-size-remind', 'commit-atomic-remind', 'context-compact',
  'context-read-remind', 'contract-test', 'depth-guard', 'dispatch-remind', 'dispatch-reminder', 'experience-deliver',
  'file-overwrite-remind', 'hooks-run', 'ledger-lesson', 'observation-hook', 'observation-record', 'rule-of-3', 'rule-of-3-tracker',
  'secret-mask', 'session-state-save', 'skill-telemetry-record', 'stage-contract-check', 'state-persist', 'stop-gate',
  'subagent-context', 'subagent-scope-check', 'subagent-scope-guard', 'telemetry-adapter', 'verification-remind', 'workflow-gate', 'workflow-mutation-denied',
  'workflow-mutation-observer', 'workflow-remind', 'workflow-stop-gate',
]);
const CORE_SCRIPTS = new Set(['bootstrap', 'kernel-router', 'prompt-route', 'session-bootstrap', 'tier-router']);

// SHA-256 of the guidance, from its heading to its last line, with LF line ends.
const GUIDANCE = new Set([
  '070df18fc3a33123226fc551a1d88ad4fd62cab7c8292caeda7a8d19c4e6fdd7',
  '0c7f65457012cbcb97d09e3224e28f2b1ca618daa7151e550d914f27c72b749f',
  '2b20db9d1985d6cca28730d6bf1d9c683c32ad48d950c129331b2be902e5ec20',
  '31b7eaf3c76cd7afa42c2c8ab150fdf15ee1caab6ca966e499902cfee6c4a3b7',
  '413a414886393970f89ac82971a90dac3d4425672085c0096016285135cc4810',
  '474b6461d3d6cab71a48aaa12383c4cb593ad14ad0cd3eae469607457507df9a',
  '69f821f9378307f86f4e34f285fac65507ef26ce67b46977f9a0cbe4b00bae5f',
  '6c26057513b34fef8938edd27fd42bb1090fb9dc00ccced8c5e94e4413a7a00e',
  '97bc5306cf81ffe3aec022b289c377df41425bdfdd3a4b6623234df4a1da28d4',
  '98130fd3b17a288ea2a28c37e0129af2d733c473584a6f2fda322754abbc1683',
  'b1630b4ab553a6ad42360398f105d1ca5e52a74d8dbfe4144d4b28cbfd166d78',
  'c112d0d250f79787b31af951dabb88a52556b2b4c4315dc9fb9d3b946120a8de',
  'c59b5910f1efe531026140c74c32e64d9b7ea4c02eb8561d0835e49318efae4c',
  'd98d0dbf00dd5b52b96fed850f59d3e1f1d3d6456451c00458c1305e096c1cb0',
  'daab57350ff94fdec078a118bf331b8def6f9356df55e3454190da62f2b101b6',
  'de8006f8413c6f3528837ecae15be65b38bff166ba5b84760a03f817e660f58a',
]);

// `group` is the hook group of the command: with our id the folder of the package can have any name.
function isShippedCommand(hook, group) {
  // The whole command has to be ours: `node <script> [--option]`. An echo, a copy or an added part is not.
  const command = hook && typeof hook.command === 'string' ? hook.command.trim() : '';
  const [, quoted, bare] = /^node\s+(?:"([^"]+)"|([^\s"]+))(?:\s+--[\w-]+)*$/.exec(command) || [];
  const script = quoted || bare || '';
  const [, folder, name] = /(?:^|[\\/])(hooks|harness-everything)[\\/]scripts[\\/]([\w-]+)\.js$/.exec(script) || [];
  if (!folder || !(folder === 'hooks' ? HOOK_SCRIPTS : CORE_SCRIPTS).has(name)) return false;
  return String(group?.id || '').startsWith('harness:') || /(?:^|[\\/])harness-(?:everything|skills)(?:@[^\\/]*)?[\\/]/i.test(script);
}

const guidanceHash = text => crypto.createHash('sha256').update(text.replace(/\r\n/g, '\n')).digest('hex');
const isShippedGuidance = text => GUIDANCE.has(guidanceHash(text));

module.exports = { HOOK_SCRIPTS, CORE_SCRIPTS, isShippedCommand, isShippedGuidance };
