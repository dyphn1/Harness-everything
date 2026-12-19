---
description: Harness OS — skeleton of the v2 "self-evolving agent OS" architecture. Layout, what is real vs stubbed, CLI, and how to opt in. Not loaded by the existing runtime.
---

# Harness OS (v2 skeleton)

The v2 design turns Harness into a self-evolving agent OS: an SOP is written once as data, every run leaves a replayable record, completion is an evidence pack bound to a tree hash, git is the gate every host shares, and a learning loop proposes SOP revisions that a human approves.

This directory is the skeleton of that design. **It changes nothing by default**: no hook, skill or script in the existing runtime requires it, and `test/roadmap.test.js` fails if one starts to.

- Phases, modules, entry/exit criteria and metrics: [ROADMAP.md](ROADMAP.md) (machine-readable: `phases.js`)
- Tests that need your own machine (real sessions, other model tiers, company tasks): [LOCAL-TESTING.md](LOCAL-TESTING.md)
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
  gates/       git floor (pre-push), CI evidence gate (report mode), private-data policy
  evidence/    evidence packs, stored as git notes (refs/notes/harness-os)
  sop/         spec format + specs/iterative-single.json, compiler (all targets), step cards and the
               route card (en/zh/ja x strong/standard/light)
  hosts/       adapter contract, claude-code/codex/git adapters with delivery, conformance kit,
               opt-in record hook, runtime hook entry, phase 5 host switch
  runtime/     live runtime: controller in the session, auto step entry, closed-choice CLI, modes
  generated/   compiler output for claude-code, codex, cursor, agents-md (checked in, not registered)
  models/      capability profiles measured from the ledger, model ladder (advice), climb
  language/    language edge: script detector, utterance events, card templates, closed routing
  lab/         counterfactual replay, paired evaluation, red-team attack corpus, v2.0.0 release bar,
               shadow comparison of v1 and v2 hooks on recorded sessions (lab/shadow), live lab of
               real agents on synthetic tasks (lab/live)
  museum/      pitfall museum runner + synthetic replay cases (incl. #687)
  learning/    revision proposals (human applies), nightly loop, orphan-skill report
  bin/hos.js   CLI
  test/        node:test contract tests (run by ci/mechanism-hos-skeleton.test.js)
  fixtures/    synthetic data only
```

## Real vs stubbed

No entry point is a stub any more: phases 0–4 are built, phase 5 has its tools (host switch, live lab, release-bar scoring), and `NotImplementedError` stays for anything later. Known problems and their state are listed in ROADMAP.md, Known problems. Nothing returns a fake default. The only no-ops are explicit ones that say why (`models.pickModel` returns `{ model: null, reason: 'ladder-disabled' }` until a ladder is set, the git adapter reports `delivered: false`).

| Built (phases 0–4) | Planned (phase) |
| --- | --- |
| event format, ledger, tree binding, migration, `recordCheck` | |
| controller fold, predicates, next action, run record | |
| replayer + divergences (incl. `work-outside-step`, `delivery-failed`) | retiring the old MUST text, status block and keyword router (5) |
| git floor pre-push + private-data rule | |
| evidence packs in git notes, CI evidence gate (report mode), compiler `git` and `ci` targets | |
| SOP spec checks, adapter contract, conformance kit (events and delivery), opt-in record hook | |
| compiler targets `claude-code`, `codex`, `cursor`, `agents-md`; adapter `deliver()`/`channelFor()` | |
| live runtime: auto step entry, facts close steps at Stop, a write after verification reopens it, shell writes seen from the tree, Stop refusal in enforce mode, `hos run`/`step`/`status` | |
| counterfactual replay, proposal lifecycle, v2.0.0 release bar (`lab/compare`) with the language gap reported beside it | |
| shadow comparison: replay recorded sessions through v1 and v2 hooks side by side, frozen exit bar (`hos shadow`) | |
| paired evaluation (counterfactual or sampled), red team (16 attacks, all held), nightly proposals, orphan-skill report | |
| cards per language (en/zh/ja) and profile (strong/standard/light), route card asked once per unrouted run, `hos run none`, measured profiles (`hos profiles`), `pickFromHistory`, `climb` | |
| pitfall museum runner + 11 synthetic cases (4 from #687, 1 from the red team) | |
| host switch, live lab with neutral host facts, `hos lab live compare` against the frozen release bar | |

## CLI

```bash
node harness-os/bin/hos.js phases
node harness-os/bin/hos.js museum
node harness-os/bin/hos.js check --run dev -- npm test     # records a check bound to the current tree
node harness-os/bin/hos.js replay <events.jsonl>
node harness-os/bin/hos.js migrate <step-facts.jsonl> --run <id> [--state workflow.json] [--write]
node harness-os/bin/hos.js gate pre-push < <git pre-push stdin>
node harness-os/bin/hos.js evidence write [--commit HEAD]   # attach a pack to a commit (git note)
node harness-os/bin/hos.js evidence show [--commit HEAD]
node harness-os/bin/hos.js evidence push [--remote origin]  # push refs/notes/harness-os for CI
node harness-os/bin/hos.js gate ci --head <sha> [--base <sha>] [--public true]
node harness-os/bin/hos.js compile iterative-single all --write # regenerate every compiled file
node harness-os/bin/hos.js run start iterative-single           # route the current run to an SOP
node harness-os/bin/hos.js run none no-fit | task-too-small     # answer the route card: no SOP for this run
node harness-os/bin/hos.js status                               # the step card for where the run stands
node harness-os/bin/hos.js step pass | skip <reason> | blocked  # resolve the step with a closed choice
node harness-os/bin/hos.js run end accepted                     # refused until the facts say so
node harness-os/bin/hos.js profiles --ladder small,mid,big --write # measure model profiles; kept in .git
node harness-os/bin/hos.js lab redteam                          # attack corpus; exit 1 on any bypass
node harness-os/bin/hos.js lab paired --variant my-spec.json    # variant vs shipped SOP over local runs
node harness-os/bin/hos.js learn nightly --write                # proposals into .git (never applied)
node harness-os/bin/hos.js learn orphans                        # skills no SOP step binds
node harness-os/bin/hos.js shadow replay ~/.claude/projects/<project>/*.jsonl # v1 vs v2 per session (subagent transcripts merged); counts kept in .git
node harness-os/bin/hos.js shadow report                        # sum against the frozen exit bar; exit 1 until it passes
node harness-os/bin/hos.js ack test-was-wrong                   # acknowledge a provenance flag (closed reasons only)
node harness-os/bin/hos.js switch --pilot --mode advise --out my-hooks.json # phase 5 host config; never writes hooks/hooks.json
node harness-os/bin/hos.js lab live compare <run dirs...>        # graded live-lab runs of both arms against the frozen release bar
```

## Opting in (phase 0 shadow fortnight)

Nothing below is installed on your machine by this branch. The one thing that runs on its own is the report-mode CI job from phase 1, which never fails a build.

1. Git floor, report-only first: add `HARNESS_OS_GIT_FLOOR=report node harness-os/bin/hos.js gate pre-push` to your own pre-push hook. Drop the variable to make it block.
2. Run checks through `hos check -- <command>` so each pass is bound to a tree. Only commands the verification contract counts are accepted (a plain test, build, lint or type check, not piped), and a run that reports 0 tests is recorded as failed. If the newest pass came after editing only test files, or after changing the check itself (package.json, a runner config), `accepted` is refused until you record why with `hos ack test-was-wrong` or `hos ack check-change-intended`.
3. Optional recorder: register `node harness-os/hosts/record-hook.js --host claude-code` as a PostToolUse hook and set `HARNESS_OS_RECORDER=1`.
4. Public repos: `git config harness-os.visibility public` turns on the private-data rule.
5. Evidence for CI (phase 1): after `hos check` passes and you commit, run `hos evidence write` and `hos evidence push`. The `Harness OS evidence gate` job reports in the pull request's job summary; a maintainer sets `HARNESS_OS_CI_GATE=block` to enforce it.
6. Live runtime (phase 2): merge `generated/claude-code/hooks.json` (or `generated/codex/hooks.json`) into your own host hooks and set `HARNESS_OS_RUNTIME=shadow` first; `advise` shows step cards, `enforce` also refuses to end a turn while a routed run is open. Start a run with `hos run start iterative-single`. Hosts without hooks can use `generated/cursor/` or `generated/agents-md/`.
7. Shadow comparison (phase 2 exit): `hos shadow replay` on your own Claude Code transcripts, then `hos shadow report`. Nothing is run on your machine beyond the hooks inside a throwaway sandbox, and nothing leaves `.git`.
8. Profiles and ladder (phase 3): once some runs are recorded, `hos profiles --ladder <cheapest,...,strongest> --write`. Cards then follow each model's record; `HARNESS_OS_PROFILE=strong|standard|light` pins one level.
9. Switch and live lab (phase 5): `hos switch --pilot --mode <mode> --out <file>` builds a host config with the hand-written hooks v2 covers swapped for v2; without `--pilot` it is refused until `hos shadow report` passes. Registering it is your step. `lab/live/` runs agents on the six synthetic tasks under either arm; results and how they were run are in ROADMAP.md, Phase 5.

## Tests

```bash
node --test harness-os/test/*.test.js
```
