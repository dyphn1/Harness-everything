---
id: E-0042
signature: cycle-train-verb-mutates-silently
class: tooling-friction
title: "Running the cycle CLI train verb without a non-mutating check mode silently started a retrain"
sites:
  - scripts/system-one-cycle.js
  - scripts/system-one-cycle/train.js
violates: unknown
scope: in
status: open
mechanism_ref: null
episodes:
  - episode: 567-cycle-train-silent-retrain
    feature: "#567/#569 System One cycle CLI (PR #569)"
    date: unknown
    closed: false
    rounds: unknown
---

## Cue

An operator or coordinator invokes `node scripts/system-one-cycle.js train ...` expecting a non-mutating check, layer-fit, or status step on an existing version directory.

## What happened

During `#567`/`#569` work, the coordinator ran the cycle CLI `train` verb expecting a non-mutating step; `scripts/system-one-cycle.js` dispatches `train` straight to `trainCycle()` in `scripts/system-one-cycle/train.js`, which immediately starts retraining any stage whose `resource-guard.json` or `train-report.json` completion criteria are not already satisfied. Neither `scripts/system-one-cycle.js` nor `train.js` offers a `--dry-run` or check-only mode.

## Lesson

- Never invoke `scripts/system-one-cycle.js train` as a read-only check or layer-fit-only step: it mutates `training/runs/<version>/` and launches `scripts/system-one-train.py` whenever a stage is not already marked complete.
- Read `scripts/system-one-cycle.js` and `docs/system-one-cycle.md` to confirm whether a verb mutates or has a `--dry-run` flag before running it against a real private cycle directory.

## Evidence

- #567 / PR #569 stage (`scripts/system-one-cycle.js`, `scripts/system-one-cycle/train.js`); exact date and round count unknown.
