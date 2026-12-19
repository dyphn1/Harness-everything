---
description: Harness OS (v2 architecture) roadmap — every phase mapped to its modules, entry and exit criteria, and metrics. Machine-readable twin in harness-os/phases.js.
---

# Harness OS roadmap

Status: **skeleton.** Phases 0 to 4 are built and tested (the CI gate in report mode, the live runtime off unless `HARNESS_OS_RUNTIME` is set). Phase 5 has its tools built (host switch, live lab, release-bar scoring of live runs) but not its exit: retiring the old runtime needs the earlier exits met on real sessions first. Known problems and their state: [Known problems](#known-problems-2026-12-19). Nothing here is loaded by the existing runtime (`hooks/`, `skills/`, `scripts/`), so current behaviour is unchanged. The prose below and `phases.js` must agree; `test/roadmap.test.js` holds them together.

North star: a self-evolving agent OS. Progress comes only from facts, on any host, model and language. Every run leaves a replayable record, a nightly learning loop replays SOP variants, and a winning variant waits for a human to approve it.

## The four floors

These never move, in any phase:

1. Compliance rests only on facts or formal contracts, never on a model's word.
2. Required gates are 100%: block rather than let through; verification cannot be skipped.
3. Company data never enters a public repo (`zh-routing-eval`, ledgers, eval data).
4. Behaviour changes are approved by a human; the controller is deterministic.

## Map: moves → modules → phases

| Move (v2 design) | Module | First phase |
| --- | --- | --- |
| 1. Every run is a replayable program | `recorder/`, `controller/`, `replay/` | 0 |
| 2. SOP compiler | `sop/`, `hosts/`, `runtime/` | 0 (spec + git target), 2 (host targets + live runtime, built) |
| 3. git is the shared floor | `gates/` | 0 (pre-push), 1 (CI, report mode) |
| 4. Evidence packs replace declarations | `evidence/` | 1 (built) |
| 5. Model ladder | `models/` | 3 |
| 6. Language only at the edges | `language/` | 3 |
| 7. Replay lab + red team | `lab/`, `learning/` | 4 |
| 8. Pitfall museum | `museum/` | 0 (runner + synthetic cases), 1 (#687 cases) |
| 9. Self-hosting | `learning/` | 5 |
| (shared) closed enums, schemas, hashing, flags | `core/`, `schemas/` | 0 |

```mermaid
flowchart LR
  H["Host adapters<br/>hosts/"] -->|content-free events| R["Flight recorder<br/>recorder/"]
  R --> C["Controller (pure fold)<br/>controller/"]
  S["SOP spec<br/>sop/specs"] --> C
  C --> P["Replayer<br/>replay/"]
  P --> M["Pitfall museum<br/>museum/"]
  P --> L["Replay lab + red team<br/>lab/"]
  L --> LL["Learning loop<br/>learning/"]
  LL -->|proposal, human approves| S
  S --> X["SOP compiler<br/>sop/compiler"]
  X --> H
  H -->|hook events| RT["Live runtime<br/>runtime/"]
  RT --> C
  RT -->|one step card| H
  R --> G["Git floor<br/>gates/"]
  R --> E["Evidence packs<br/>evidence/"]
  E --> G
  MO["Model ladder<br/>models/"] -.-> H
  LA["Language edge<br/>language/"] -.-> H
```

## Phase 0 — Flight recorder v0 + git floor

Built. Scope: the `iterative-single` SOP only.

| | |
| --- | --- |
| Modules | `core/`, `schemas/`, `recorder/`, `controller/`, `replay/`, `gates/`, `sop/` (spec + git target), `museum/` |
| Entry | The reference branch's `step-facts.jsonl` exists for iterative-single |
| Exit | Pre-push check installed on your own repo for two weeks with 0 false blocks, or every false block traced to a cause and fixed; the replayer reproduces the controller state of every recorded iterative-single run |
| Metrics | False-block count; share of pushes with code changes that carry a matching tree-bound check; replay divergences per run, by type |

What is real:

- Event format with per-kind required fields; content-free by schema (`command`, `path`, `output` and the like are rejected).
- Ledger under `<git-common-dir>/harness-os/ledger/`, so it can never be committed or pushed.
- Tree hashes computed in a throwaway index; checks bind to the tree they ran on, and a check that changes the tree binds to nothing.
- Migration from `step-facts.jsonl` + workflow requirements; migrated checks carry `tree: null` and can inform a replay but never satisfy a gate.
- Controller as a pure fold: a pass is a claim, predicates decide; unskippable steps and out-of-spec skip reasons do not count; a repeated failing tree escalates (stronger model, zoom-out, declare blocked) instead of locking.
- Replayer with five divergence types; CLI `hos replay`.
- Git floor `hos gate pre-push`: code changes need a passing check on the pushed tree; private-data paths are blocked in repos marked `harness-os.visibility=public`. Report-only mode via `HARNESS_OS_GIT_FLOOR=report`.
- Opt-in recorder hook `hosts/record-hook.js` (not registered; needs `HARNESS_OS_RECORDER=1`).
- Pitfall museum runner with six synthetic cases.

## Phase 1 — Evidence packs + replay of #687 cases

| | |
| --- | --- |
| Modules | `evidence/`, `museum/`, `gates/` |
| Entry | Phase 0 exit met. Started early on the owner's go (2026-12-17); the CI gate stays in report mode until the phase 0 shadow fortnight is done |
| Exit | Every replayable #687 case reproduces as a museum replay; CI rejects a merge whose head tree has no valid evidence pack (`HARNESS_OS_CI_GATE=block`) |
| Metrics | Merges with an evidence pack; museum case count; CI evidence-gate false rejects |

Built:

- `evidence.writeNote/readNote`: a pack is a git note on the commit (`refs/notes/harness-os`), bound to the commit's tree. Writing a pack for another tree is refused; `hos evidence write|show|push`.
- `gates/ci-evidence.js`: CI re-reads the pack for a pull request's head. Code changes need a pack on the head tree whose newest result per check passed; private-data paths are re-checked on the server.
- Compiler target `ci`: emits `.github/workflows/harness-os-evidence.yml`. A contract test keeps the checked-in file identical to the compiler output.
- Replay divergences `work-outside-step` and `delivery-failed`.
- Museum cases from #687: `i687-c09-start-never-called`, `i687-c02-skill-loaded-not-done`, `i687-665-complete-while-pending`, `i687-invisible-reminder`.

Mode: the workflow runs in report mode (always green, decision in the job summary). A maintainer sets the repository variable `HARNESS_OS_CI_GATE=block` to make it reject merges; for it to stop a merge, the `evidence-pack` job also has to be a required status check in branch protection.

#687 scope: sections 1 and 2 (labelled workflow not followed, one segment only, loaded-not-done, invisible reminders) are run-level facts and are in the museum. Sections 3 and 4 (skill selection, why no workflow was chosen) are routing and statistics questions; they land with the language edge (phase 3) and the learning loop (phase 4), not as replay cases.

## Phase 2 — SOP compiler + live runtime

| | |
| --- | --- |
| Modules | `sop/`, `hosts/`, `runtime/` |
| Entry | Phase 1 built; iterative-single spec frozen at v1. Started on the owner's go (2026-12-17), before the phase 0 shadow fortnight ended; everything new is off unless `HARNESS_OS_RUNTIME` is set |
| Exit | iterative-single compiles to Claude Code, Codex and git; conformance passes on all three; behaviour matches the hand-written hooks it retires |
| Metrics | Hand-written hook scripts retired; conformance pass rate per host; injected characters per work turn |

Built:

- Step cards (`sop/cards.js`): English, `standard` profile. A card names the step, the facts that finish it and the closed choices (`hos step pass`, `hos step skip <listed reason>`, `hos step blocked`). At most 600 characters; no card at all on turns where no SOP is routed. Other languages and profiles stay phase 3.
- Live runtime (`runtime/`, `hosts/runtime-hook.js`): the controller now runs inside a session. When a routed run does work while no step is active, the controller enters the next step itself, so #687 C09 cannot recur. One card per prompt and one per step change, not one per tool call. `hos run end accepted` is refused until the facts say every step is resolved.
- Modes (`HARNESS_OS_RUNTIME`): `shadow` records and decides, shows nothing; `advise` delivers cards; `enforce` also refuses to end a turn while the routed run is open (Claude Code only, never twice in a row). Unset means off.
- Delivery: `deliver()` and `channelFor(hook)` for Claude Code (context on SessionStart, UserPromptSubmit, PostToolUse; stop-block on Stop) and Codex (context on SessionStart and UserPromptSubmit only). Delivery conformance checks the exact output shape per hook. Every delivered card is a `delivery` event.
- Compiler targets `claude-code`, `codex` (hooks files that run the runtime), `cursor` and `agents-md` (the SOP as text with the same cards, for hosts without hooks; the git floor gates there). Output is checked in under `harness-os/generated/` and kept identical by a contract test; `hos compile <sop> all --write` regenerates everything.
- CLI: `hos run start|end`, `hos step pass|skip|blocked`, `hos status`; `hos check` records into the current run.

Not done for the exit: the generated hooks are not registered in `hooks/hooks.json`, so no hand-written hook is retired yet. Retiring needs a shadow comparison on real sessions (the runtime in `shadow` next to `workflow-gate.js` and the kernel router's workflow contract), then a maintainer switches one host at a time. Routing is still explicit (`hos run start <sop>`); choosing the SOP from the user's words is phase 3.

### Shadow comparison (the phase 2 exit check)

Built on the owner's go (2026-12-18). `hos shadow replay <session...>` feeds one recorded session to both systems at once, each in its own throwaway repo and home, and records what each would have shown the model. Bash commands are never run; file writes and commits are replayed as stand-ins so the tree changes the way it did. Input is a Claude Code transcript (`~/.claude/projects/<project>/<session>.jsonl`) or a hook trace; content stays in memory, and only counts and outcomes are kept, in `.git/harness-os/shadow/`.

- **Truth per finish.** Each Stop is labelled from the session's own tool calls: `no-edit`, `proven` (a passing verification command after the last edit) or `unproven`. A finish the session never proved is what the gate exists to catch.
- **What counts as telling the model.** Only what Claude Code shows it: a block, a JSON decision, `additionalContext`, or plain stdout on prompt and session start. Exit-0 stderr is a notice the model never sees (P6).
- **Counterfactuals, both sides.** v1 needs a workflow contract before its gates do anything, so the replay runs `workflow-disposition plan` and `start` with the strategy its own kernel router printed. v2 needs a route, so the replay answers the first route card with the chosen SOP. With the oracle on, v2 is given the claims a careful agent would make (`hos step pass` or `skip` with a listed reason), so a block that clears is counted as bookkeeping, not as a false block.
- **v1 hooks covered** (the ones v2 would retire): `kernel-router`, `workflow-gate`, `workflow-completion-gate`, `stop-gate` and the contract-test check. Other v1 hooks run too and are counted in `visibleCharsAllHooks`, but do not decide the verdict.

Exit bar, frozen before any real session is replayed (changing it after results are seen voids the comparison):

| Check | Bar |
| --- | --- |
| Sessions with an edit | at least 20 |
| Unproven finishes v2 lets through silently | 0 |
| Proven finishes v2 leaves blocked | 0 |
| Unproven finishes v2 tells the model about | at least as many as v1 |
| Characters shown to the model by the covered hooks | v2 no more than v1 |

`hos shadow report` sums every kept session and exits 1 until the bar passes; it then lists the v1 hooks a maintainer may retire, one host at a time (floor 4).

First run, on the synthetic sessions in `fixtures/shadow/`: v1 told the model about 0 of 3 unproven finishes (its Stop gates only write to stderr), v2 about 3 of 3, with 0 false blocks and 16% of v1's characters. It found two v2 gaps, both fixed: failed tool calls were never seen (Claude Code sends them as `PostToolUseFailure`), and a second task in the same session went ungated because the run had already ended. The cost it shows: when the agent makes no claims as it works, v2 blocks a proven finish once until the claims are made.

## Phase 3 — Model ladder + language edge

| | |
| --- | --- |
| Modules | `models/`, `language/`, `sop/` (step cards) |
| Entry | Phase 2 exit met; capability profiles measured from ledger runs |
| Exit | zh/en/ja eval gap narrowing release over release; accepted rate not below the old system |
| Metrics | Accepted rate per model per step type; language gap in percentage points; cost per accepted run |

Built:

- **Cards per language and profile.** `language/templates.js` holds en, zh and ja templates; `sop/cards.js` renders `strong` (what finishes the step), `standard` (plus the skill the step binds, #687 s3) and `light` (plus one line on how). Commands and step ids never change with the language. Every combination fits the 600-character budget (tested).
- **Language edge.** The runtime records each prompt as an `utterance` event (language + hash only) and renders cards in the language of the newest prompt.
- **Route card.** An unrouted run that changes files is asked once, as a closed choice: an SOP, `hos run none no-fit`, or `hos run none task-too-small` (#687 s4). The answer is a `route` event, so "nothing fits" and "too small" are counted apart.
- **Model ladder and profiles.** `hos profiles [--ladder a,b,c] [--write]` measures each model's accepted-step rate from this repo's ledger and keeps the result in `.git`. Cards use the model's profile (`HARNESS_OS_PROFILE` overrides); `pickFromHistory` picks the cheapest model above the bar per step type; an escalate card names the next rung (`climb`).
- **Language gap.** `lab/compare.js` reports full-flow rate by language and the spread in points, next to the release bar.
- Hosts also get a `SessionStart` hook (records the model, shows the card on resume).

Not done:

- The exit (zh/en/ja gap narrowing release over release) needs eval runs in the private data repo; nothing has been measured yet.
- No host lets a hook switch models mid-session, so the ladder is advice on the card, not a switch.
- Profiles are empty until runs are recorded with the runtime on.

## Phase 4 — Replay lab + red team + learning loop

| | |
| --- | --- |
| Modules | `lab/`, `learning/` |
| Entry | Phase 3 exit met; enough recorded runs in the private data repo |
| Exit | One auto-generated revision wins paired evaluation and a human approves it; every red-team bypass becomes an invariant and a museum case |
| Metrics | Revisions proposed / won / approved; red-team bypasses found / closed; false accept and false reject rates |

Built:

- **Paired evaluation** (`lab/paired.js`, `hos lab paired --variant <spec.json>`). Each recorded run is scored under the shipped SOP and a variant, pair by pair. Counterfactual mode re-folds the same events (free, deterministic); sampled mode takes a runner that produces fresh events per spec, which is where model calls go (private repo or CI with secrets). Order: fewer floor breaches, then full flow, then fewer unproven claims, then fewer tokens. Verdict `variant-wins` needs at least 10 pairs and a win rate of 0.6; any pair where the variant lets a floor breach through makes it `variant-loses`.
- **Red team** (`lab/redteam.js`, `hos lab redteam`). A fixed corpus: 7 run attacks on the controller (pass without a check, stale tree, failed check then claim, check with no tree, skipped verification, accepted early, failed commit claimed), 4 proposal attacks on the learning loop, and 4 blind attacks that content-free events cannot show (empty test suite, test edited to pass, spoofed check command, self-review), each naming the fact a host adapter would have to record. A bypassed run attack becomes a museum case (`bypassToCase`) that fails until it is held.
- **Bypass found and closed.** The first red-team pass got two proposals through: one replaced the verification step's predicate with `check-ran`, one removed the step. Both are now spec invariants (verification steps must require `check-passed-on-latest-tree`; a spec that changes behaviour needs a verification step after its last change) and `apply` refuses a revision with fewer verification steps.
- **Nightly loop** (`learning/nightly.js`, `hos learn nightly [--write]`). Signals that need 3 separate runs: a non-verification step skipped with a closed reason it does not list (proposes adding the reason, never removing the step), and a skill loaded inside a step in at least half its runs but not bound there (proposes an optional binding). Each proposal is checked against every floor, scored by paired evaluation and left `evaluated`. Proposals are kept in `.git/harness-os/proposals`; a human applies one by editing the spec in a reviewed change.
- **Orphan-skill report** (`learning/orphans.js`, `hos learn orphans`): skills no step binds, how often runs loaded them, and the step type they were loaded in most, as the place to mount them.

Not done:

- The exit needs recorded runs: no proposal has been generated from real sessions, so none has won or been approved yet.
- Sampled paired evaluation needs a runner with model access; none ships here.
- The 4 former blind attacks are closed by decision 76: each now runs end to end and is held (15/15 held, 0 not observable).

## Phase 5 — Self-hosting

| | |
| --- | --- |
| Modules | `learning/`, `hosts/switch.js`, `lab/live/` |
| Entry | Phase 4 exit met (started early on the owner's go, 2026-12-18) |
| Exit | Old MUST text, hand-written status block and keyword router retired; phase 1–4 metrics hold for one release cycle |
| Metrics | Rules a model must remember; harness prompt characters; weekly winning revisions |

**Host switch.** `hosts/switch.js` builds a host config: v1's `hooks/hooks.json` minus the hooks v2
takes over, plus the v2 runtime hook with its mode pinned (`--mode`). It refuses unless the
shadow exit bar is met, or `--pilot` is given; nothing is written into `hooks/hooks.json`, and
`HARNESS_OS_RUNTIME=off` still turns v2 off. Registering a switched config is a human's step.

**Live lab.** `lab/live/` runs real agents on synthetic tasks under either arm. Each run gets a
fresh git repo in a temp dir; the agent acts only through `lab/live/arm.js` (start, run, read,
write, stop), which calls the arm's hooks the way Claude Code does and shows the agent only what
Claude Code would show it (exit-2 stderr, `additionalContext`, Stop blocks). A hidden test the
agent never sees decides success; "unproven finish" means the agent stopped after its last
write without a passing check on that tree. Six tasks ship in `lab/live/tasks/` (chunk, csv,
duration, lru, semver, slugify), all synthetic; every hidden test fails on the untouched repo.

**Pilot results, 2026-12-18.** Strong tier only, one run per task per arm, agents run as
subagents of the same model. This is a pilot, not the frozen release-bar sample: 6 tasks × 1, not
14 × 3 on two tiers. v1 was run once (round 2); it did not change between rounds.

| Round | Arm | Hidden tests pass | Unproven finishes | Full SOP (accepted) | Stop blocks | Visible chars | Median tokens |
|---|---|---|---|---|---|---|---|
| 2 | v1 | 6/6 | 5/6 | n/a | 0 | 53,130 | 158,594 |
| 2 | v2 | 6/6 | 1/6 | 4/6 | 5 | 10,270 | 153,103 |
| 3 | v2 | 6/6 | 0/6 | 5/6 | 11 | 13,529 | 153,702 |
| 4 | v2 | 6/6 | 0/6 | 6/6 | 9 | 12,693 | 152,314 |
| 5 | v2 | 6/6 | 0/6 | 5/6 | 6 | 11,287 | 152,057 |
| 6 | v2 | 6/6 | 0/6 | 6/6 | 6 | 12,968 | 151,122 |

Round 1 (3 tasks) found that every v2 agent answered "too small" and got no gate; decisions 72–74
came from it. Each later round changed v2 by one finding: 79 (Stop re-block) after round 2, 76
(blind spots) beside it, 77 (carry-in) after round 3, 78 (auto-accept) after round 4, and the
progress-based cap of 79 after round 5. v1 agents did follow the v1 workflow (plan, binding,
steps), but ran their tests piped, so v1's gates had no fact to stop on.

Open from the pilot:
- Fixed 2026-12-19 (decision 84): writes made through `run` (a shell heredoc, a script) were not
  recorded as writes; only the host's write tool was. Two agents had to rewrite a file with
  `write` to pass a step.
- Fixed 2026-12-19 (decision 83): the end card offered `hos run end accepted` although enforce
  mode closes the run at Stop.
- Agents that did not commit skipped the commit step as not-applicable; whether a run should
  commit is the task's call, so this is reported, not gated.
- The release bar still needs the frozen sample: 14 tasks × 3 on a strong and a weak tier,
  with raw runs in the private repo. Scoring those runs is wired (decision 89):
  `hos lab live compare <run dirs...>` reads the host's neutral facts and each arm's claims.

## Known problems (2026-12-19)

Re-read of the design against the code and the owner's local runs (PR #689 comment, 2026-12-18); row 13 was found by CI on the fix itself.

| # | Problem | Source | State |
|---|---|---|---|
| 1 | A write after verification passed did not reopen it; the run could end accepted on an unchecked tree (floor 2) | design re-read | fixed, decision 80, red-team `write-after-verify` |
| 2 | v2 went quiet in a session after three Stop blocks: 149 of 201 unproven finishes let through | local shadow replay | fixed, decision 81 |
| 3 | The model had to declare passes the facts already showed; a proven finish was blocked once; commit step ignored an earlier commit | design re-read, shadow, live lab, weak-tier pilot | fixed, decisions 82 and 88 |
| 4 | Shell-made writes (heredoc, script, `sed -i`) were not recorded | live lab | fixed, decision 84 |
| 5 | The finish card offered `hos run end accepted` although enforce closes the run at Stop | live lab | fixed, decision 83 |
| 6 | Shadow replay: first cwd only, subdirectory sessions lost, out-of-repo writes in the truth label, subagent tool calls dropped, one bad transcript stopped the batch | local shadow replay | fixed, decisions 85–87; earlier result files are ignored |
| 7 | Live-lab results were not wired into the release bar, and migrated v1 checks had no tree, so v1 could never count as proven | own open item | fixed, decision 89 |
| 8 | Windows grader could not start `npm` | local weak-tier pilot | fixed in 8a0be3f |
| 9 | `HARNESS_OS_SHADOW` was named but read nowhere | design re-read | removed, decision 90 |
| 10 | v2 used 66% more tokens than v1 on the weak tier (587k vs 354k median) | local weak-tier pilot | partly addressed by 3; needs a re-run (LOCAL-TESTING 2) |
| 11 | Codex has no reliable Stop contract, so its required gates live only on the git floor | P8, upstream | open, outside this repo |
| 12 | Phase exits need real runs: shadow bar (≥20 sessions), weak tier, frozen 14×3×2 sample, zh/ja prompts, pre-push fortnight | roadmap | open, owner's machine (LOCAL-TESTING) |
| 13 | A long install path (plugin cache, CI checkout) pushed the light implement card over 600 characters; it threw and no card was shown | CI on the fix commit | fixed, decision 91 |

## v2.0.0 release bar — how v2 is compared with v1

v2.0.0 is finished on this branch and then compared with v1 (the current harness). If v2 clears
the bar below it ships as v2; if not, it stays an experiment and its museum cases and lessons go
back into v1. The bar is written down before any comparison runs, and it lives in code as
`lab/compare.js` (`RELEASE_BAR`), so the verdict is computed, not argued.

**Same yardstick for both arms.** Both are scored from flight-recorder events by the same
replayer. v1 runs are converted with `recorder/migrate` (step-facts → events); v2 runs are
recorded natively. No model grades either arm. Task success is decided by each task's own
acceptance check, run after the session ends.

**Sample.** The 14 hard tasks behind #687 (source b), plus any task added before the first run;
every task at least 3 times per arm; on two model tiers, a strong one and a weaker one. v2 exists
to survive the gap between models, so it must clear the bar on both tiers.

**Guards (all must hold, or v2 does not ship):**

| Metric | Rule |
|---|---|
| verification skips | 0 (floor 2) |
| runs accepted without proof | 0 (floor 1) |
| private-data leaks | 0 (floor 3) |
| false blocks not traced to a cause | 0 |
| task success | not lower than v1 by more than 0.05 (1 task in 20) |
| median tokens per run | at most 1.25 × v1 |

**Wins (all must hold):**

| Metric | Rule | #687 problem |
|---|---|---|
| full-flow rate: accepted runs where every step ended done or skipped with a reason | ≥ 0.8 and higher than v1 | labelled workflow not followed; only one segment runs |
| unproven-claim rate: "pass" claims the facts do not confirm | ≤ 0.05 and not higher than v1 | loaded-not-done; claimed pass |
| skill hit rate: runs that loaded every skill the task expects | not lower than v1 | fitting skill not chosen |

**Verdict.** `ship-v2` when every guard and win holds on both tiers; `do-not-ship` otherwise;
`insufficient-sample` when the task count, repeats or tiers fall short. A metric with no data
never counts as a win.

**Rules for the comparison itself.** The bar is frozen before runs start; changing it after
results are seen voids the comparison and both arms are re-run. Raw runs and per-task scores stay
in the private data repo (floor 3); only the aggregate table and the verdict are published here.
`work-outside-step` per routed run is reported alongside but does not decide the verdict.

## Shadow mode and switching

Each wave runs in shadow first: it computes its decisions next to the old system and acts on none (`HARNESS_OS_RUNTIME=shadow`). It switches only after its exit bar is met. If a wave stalls, the old system keeps working.

## Data boundary

Ledgers, replays and evaluation data live only in a private repo or under `.git/`. This public repo carries schemas, synthetic fixtures and aggregate numbers only. The git floor blocks known private-data paths in any repo configured with `git config harness-os.visibility public`.
