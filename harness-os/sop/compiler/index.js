'use strict';

// SOP compiler (move 2, wave 2). One spec in, one artifact per target out. Adding a host means
// adding a target here plus passing hosts/conformance for it; nothing else changes.
//
// Phase 0 implements the `git` target because the git floor already exists: it emits the
// configuration the pre-push check reads. Every other target is a loud stub.

const { assertSpec } = require('../spec');
const { notImplemented } = require('../../core/errors');

const TARGETS = Object.freeze({
  git: { phase: 0, compile: compileGit },
  'claude-code': { phase: 2, compile: () => notImplemented('sop compiler target claude-code (hooks.json + step cards)', 2) },
  codex: { phase: 2, compile: () => notImplemented('sop compiler target codex (hooks + AGENTS.md section)', 2) },
  cursor: { phase: 2, compile: () => notImplemented('sop compiler target cursor (rules)', 2) },
  'agents-md': { phase: 2, compile: () => notImplemented('sop compiler target agents-md', 2) },
  ci: { phase: 1, compile: () => notImplemented('sop compiler target ci (evidence re-verification job)', 1) },
});

function compileGit(spec) {
  const verify = spec.steps.filter(step => step.done.includes('check-passed-on-latest-tree'));
  return {
    target: 'git',
    sop: spec.id,
    version: spec.version,
    prePush: { requireVerifiedTree: verify.length > 0, verificationSteps: verify.map(step => step.id) },
  };
}

function compile(spec, target) {
  assertSpec(spec);
  const entry = TARGETS[target];
  if (!entry) throw new Error(`unknown compile target ${target}; known: ${Object.keys(TARGETS).join(', ')}`);
  return entry.compile(spec);
}

module.exports = { TARGETS, compile };
