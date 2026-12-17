---
description: Harness OS — skeleton of the v2 "self-evolving agent OS" architecture. Layout, what is real vs stubbed, CLI, and how to opt in. Not loaded by the existing runtime.
---

# Harness OS (v2 skeleton)

The v2 design turns Harness into a self-evolving agent OS: an SOP is written once as data, every run leaves a replayable record, completion is an evidence pack bound to a tree hash, git is the gate every host shares, and a learning loop proposes SOP revisions that a human approves.

This directory is the skeleton of that design. **It changes nothing by default**: no hook, skill or script in the existing runtime requires it, and `test/roadmap.test.js` fails if one starts to.

- Phases, modules, entry/exit criteria and metrics: [ROADMAP.md](ROADMAP.md) (machine-readable: `phases.js`)
- Why each design choice was made: [DECISIONS.md](DECISIONS.md)

## Layout

```text
harness-os/
  ROADMAP.md  DECISIONS.md  phases.js  index.js
  core/        closed enums, errors (loud stubs), schema validator, hashing, flags
  schemas/     event, run-record, sop-spec, step-card, evidence-pack, capability-profile,
               run-contract, revision-proposal, replay-case
  recorder/    flight recorder: event format, ledger (.git/harness-os/ledger), tree hashes,
               step-facts migration, recordCheck
  controller/  pure deterministic fold + fact predicates + next action
  replay/      replayer: controller vs recorded runtime, divergences
  gates/       git floor (pre-push), private-data policy, CI gate stub
  evidence/    evidence packs (build/validate real; git notes stub)
  sop/         spec format + specs/iterative-single.json, compiler (git target real), step cards stub
  hosts/       adapter contract, claude-code/codex/git adapters, conformance kit, opt-in record hook
  models/      model ladder contract (no-op default)
  language/    language edge (script detector real; routing stub)
  lab/         counterfactual replay (real), paired evaluation + red team (stubs)
  museum/      pitfall museum runner + synthetic replay cases
  learning/    revision proposals with human approval; nightly loop stub
  bin/hos.js   CLI
  test/        node:test contract tests (run by ci/mechanism-hos-skeleton.test.js)
  fixtures/    synthetic data only
```

## Real vs stubbed

Every stub throws `NotImplementedError` naming the phase that will build it; none returns a fake default. The only no-ops are explicit ones that say why (`models.pickModel` returns `{ model: null, reason: 'ladder-disabled' }`, the git adapter reports `delivered: false`).

| Built (phase 0) | Stubbed (phase) |
| --- | --- |
| event format, ledger, tree binding, migration, `recordCheck` | `evidence.writeNote/readNote` (1) |
| controller fold, predicates, next action, run record | `gates.ciEvidenceGate`, compiler `ci` target (1) |
| replayer + divergences | compiler `claude-code`/`codex`/`cursor`/`agents-md` targets, adapter `deliver()` (2) |
| git floor pre-push + private-data rule | step cards, `language.routeUtterance`, `models.climb/pickFromHistory` (3) |
| SOP spec checks, git compile target | `lab.pairedEvaluation`, `lab.redTeam`, `learning.nightly`, `learning.orphanSkillReport` (4) |
| adapter contract, conformance kit, opt-in record hook | |
| evidence pack build/validate, counterfactual replay, proposal lifecycle | |
| pitfall museum runner + 6 synthetic cases | |

## CLI

```bash
node harness-os/bin/hos.js phases
node harness-os/bin/hos.js museum
node harness-os/bin/hos.js check --run dev -- npm test     # records a check bound to the current tree
node harness-os/bin/hos.js replay <events.jsonl>
node harness-os/bin/hos.js migrate <step-facts.jsonl> --run <id> [--state workflow.json] [--write]
node harness-os/bin/hos.js gate pre-push < <git pre-push stdin>
```

## Opting in (phase 0 shadow fortnight)

Nothing below is installed by this branch.

1. Git floor, report-only first: add `HARNESS_OS_GIT_FLOOR=report node harness-os/bin/hos.js gate pre-push` to your own pre-push hook. Drop the variable to make it block.
2. Run checks through `hos check -- <command>` so each pass is bound to a tree.
3. Optional recorder: register `node harness-os/hosts/record-hook.js --host claude-code` as a PostToolUse hook and set `HARNESS_OS_RECORDER=1`.
4. Public repos: `git config harness-os.visibility public` turns on the private-data rule.

## Tests

```bash
node --test harness-os/test/*.test.js
```
