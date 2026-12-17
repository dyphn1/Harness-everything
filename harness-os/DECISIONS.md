---
description: Design decisions taken while building the Harness OS skeleton, each with its reason. Decisions here can be revisited; the four floors cannot.
---

# Harness OS skeleton — decisions

The v2 design pre-approved on-topic choices. These are the ones the skeleton had to make, with the reason for each.

| # | Decision | Reason |
| --- | --- | --- |
| 1 | New top-level `harness-os/`, nothing wired into `hooks/`, `skills/`, `scripts/` or `plugins/` | Keeps current behaviour byte-for-byte; a test fails if the runtime starts requiring it. Waves switch over one at a time after shadow mode. |
| 2 | Built on `claude/iterative-single-step-signals` | Its content-free fact classifier and closed skip reasons are the seed of the recorder. `hosts/tool-payload.js` reuses `classifyTool`, so the two recorders cannot disagree. |
| 3 | Ledger under `<git-common-dir>/harness-os/ledger/` | git never tracks its own directory, so floor 3 holds structurally for the ledger, not only by a check. |
| 4 | Checks bind to a tree hash computed in a throwaway index | Fixes P4 (time-based freshness). Does not touch the user's index. A check that changes the tree binds to nothing. |
| 5 | Migrated facts get `tree: null`; a null tree never satisfies a gate | Old facts have no tree. They can inform a replay (`unobserved`) but must not become proof. |
| 6 | Predicates return `true`, `false` or `unobserved` | Missing facts are unknown, never consistent. Same rule as the reference branch's `consistency`. |
| 7 | The controller maps runtime step ids to spec steps by type | Current plans name steps freely (`Step 1`); the spec names them by role. Mapping by type lets old runs replay without rewriting them. |
| 8 | A skippable step the plan never entered is not a divergence; a required one is | Leaving out an optional step is the plan's choice. Leaving out verification is not. |
| 9 | No-progress = the same failing tree checked again with no change; it escalates, never locks | Decision 1 of v2 (no Rule-of-3, #394). Options are stronger model, zoom-out, declare blocked. |
| 10 | Git floor blocks by default once installed; `HARNESS_OS_GIT_FLOOR=report` for shadow | It only runs where someone installed it. Floor 2 says required gates are 100%, and the phase-0 bar is measured in report mode first. |
| 11 | Private-data rule applies only in repos marked `harness-os.visibility=public` | The same gate must run in the private data repo, where those paths are legitimate. |
| 12 | Events are content-free by schema (`additionalProperties: false`) | A free-text field cannot be added by accident; `command`, `path`, `output` are rejected outright. |
| 13 | Own small JSON Schema validator; unsupported keywords are rejected | The package has no runtime dependencies. Rejecting unknown keywords stops a schema from looking stricter than it is enforced. |
| 14 | Stubs throw `NotImplementedError(phase)`; tests check every phase exists | A silent stub would look like a working gate or replay, which is the failure the design removes. |
| 15 | Learning proposals: only `approved` applies, approval needs a named human and time, and the result must still pass spec checks | Floor 4, and a proposal can never make verification skippable. |
| 16 | Language detector is script-based and only tags events | Routing by substring is what v2 removes; the detector never routes, it only feeds parity metrics. |
| 17 | Museum cases are synthetic | Real runs are company data (floor 3). The #687 cases are synthetic reproductions of the patterns the public issue describes; real recorded runs stay in the private data repo. |
| 18 | One contract test entry point `ci/mechanism-hos-skeleton.test.js` | Picked up by the existing mechanism suite, so `npm test` covers the skeleton with no change to the runner. |
| 19 | Phase 1 started before the phase 0 shadow fortnight ended | The owner said go on 2026-12-17. To keep floor 4, the one piece that affects other people (the CI gate) ships in report mode. |
| 20 | CI gate is report mode by default; `HARNESS_OS_CI_GATE=block` (a repository variable) enforces it | The workflow runs for every contributor once merged; blocking merges is a behaviour change a human turns on. Pre-push defaults to block because only someone who installs it runs it. |
| 21 | Evidence is a git note keyed by commit, the pack is bound to the tree | Notes travel with the commit without changing its hash; binding to the tree means a rebase or amend that changes content needs new evidence, one that does not change content keeps it valid once rewritten. |
| 22 | A pack is satisfied when the newest result of each distinct check on the tree passed | A flaky test re-run on the same tree should count by its last run; any check whose last run failed still blocks. |
| 23 | CI verifies the pack; it does not re-run the recorded commands | Packs hold check ids (hashes), not commands (floor 3 and content-free events). The existing CI test jobs run on the same tree, so together they re-verify. |
| 24 | Packs are written by an explicit `hos evidence write`, not automatically at commit or push | Writing notes from a hook would touch every user's repo; phase 2 compiles it into the host hooks once the SOP compiler exists. |
| 25 | The CI workflow file is generated by the compiler's `ci` target and checked in | One source of truth; a contract test fails if the file is edited by hand. |
| 26 | `work-outside-step` counts one divergence per gap, and only after the run routed to this SOP | A 20-minute stretch of edits is one fact, not one per write; unrouted runs (no workflow chosen) are allowed to work freely. |
| 27 | Undelivered host messages are a divergence (`delivery-failed`) | #687: exit-0 stderr reminders never reach the model. A reminder that is not delivered does not exist, so the record has to show it. |
| 28 | #687 sections 3–4 (skill selection, why no workflow) are not museum cases | They are routing and statistics questions about many runs, not facts inside one run; they go to phases 3–4. |
| 29 | v2 vs v1 is decided by a pre-registered bar in code (`lab/compare.js`) | The owner will ship v2 only if it does better. Writing the bar before the runs, as data, stops the result from shaping the test. Changing it after results voids the comparison. |
| 30 | Both arms are scored by the same replayer from recorded events; v1 via step-facts migration | A model grading its own harness is the bias v2 removes. One yardstick, deterministic. |
| 31 | v2 must clear the bar on a strong and a weaker model tier | The motivation is the gap between models; winning only on the strong tier would not show that. |
| 32 | Primary wins are full-flow rate and unproven-claim rate; cost and task success are guards | These are the #687 problems v2 was built for. A process gain that makes the work worse or costs more than 1.25× is not a win. |
| 33 | Full flow means every step ended done or skipped with a reason, not only the required ones | #687's "only one segment runs" leaves skippable steps pending; counting required steps alone would hide it. |
| 34 | When a routed run does work with no active step, the controller enters the next step itself (`reason: controller-auto`) | #687 C09: the plan was recorded but `start` was never called. Entering is deterministic from the spec, so it is the controller's job; finishing a step stays a closed choice checked against facts. |
| 35 | The live runtime is off unless `HARNESS_OS_RUNTIME` is `shadow`, `advise` or `enforce` | Floor 4: showing the model cards or refusing to end a turn changes behaviour, so a human turns it on, one level at a time. |
| 36 | Compiled host files live in `harness-os/generated/` and are not registered in `hooks/hooks.json` | Registering them would change every user's session. Retiring a hand-written hook needs a shadow comparison first, then a maintainer switches one host at a time. |
| 37 | One card per prompt and one per step change, never one per tool call; no card on unrouted turns | The card budget (0 on chat turns, 600 on work turns) and the owner's principle: where the agent can act freely, stay out of the way. |
| 38 | Stop refusal only in `enforce`, only on hosts with a stop-block channel, and never twice in a row | A blocked Stop that loops would trap the session; `stop_hook_active` means the model already saw the card once. Codex has no reliable Stop contract (P7), so its required gates stay on the git floor. |
| 39 | A card made where the host has no channel waits for the next prompt and is not recorded as a failed delivery | Codex shows nothing after a tool call. Writing the card there would be invisible (P6); deferring it is honest, and `delivery` events only record cards that were actually handed to a channel. |
| 40 | `hos step pass` without the facts is refused but still recorded | The claim is a fact about the run (it feeds the unproven-claim metric); the step stays active, so the claim changes nothing. |
| 41 | `hos run end accepted` is refused until the controller's next action is "accepted" | Floor 1 at the point of decision, not only in replay afterwards. `blocked` and `abandoned` are always allowed. |
| 42 | Cards are English with the `standard` profile only; other languages and profiles throw | Phase 3 builds the language edge and model ladder. A silent English fallback would hide that the card is not in the user's language. (Superseded by 44 and 48 in phase 3; unknown languages and profiles still throw.) |
| 43 | Hosts without hooks (cursor, agents-md) get the SOP as text and the same cards; the git floor gates | They report no tool events, so the controller cannot see their work; promising enforcement there would be a claim without facts. |
| 44 | Cards come from a template per language (en, zh, ja), not from translating English text; commands, step ids and step types stay as they are | The controller reads commands and ids, the model reads the prose. Keeping both in one fixed form means a card in any language resolves the same way. |
| 45 | The language of a run is the script of the newest user message (kana → ja, Han → zh, else en) | Deterministic and cheap. It only picks a template and tags metrics; it never routes (decision 16 still holds). |
| 46 | `utterance` events keep the language and a 16-hex hash of the message, nothing else | Floor 3 and content-free events: the ledger can count languages and repeated prompts without holding what anyone wrote. |
| 47 | An unrouted run is asked to choose once, at its first file change, with a closed route card: an SOP, `none no-fit`, or `none task-too-small` | #687 section 4 and the owner's question "沒有適合的，還是真的都是小任務": the answer becomes a counted fact instead of a guess. Chat turns stay free; a run that answered or was already asked is never asked again. |
| 48 | `strong` cards carry only what finishes the step; `standard` adds the bound skill; `light` adds one line on how | #687 section 3: fitting skills were not chosen, so the default card names the skill the step binds. A model whose record shows it does not need the hint is not charged for it. |
| 49 | Capability profiles are measured from this repo's own ledger (`hos profiles`) and kept in `.git/harness-os/profiles.json` | A profile is a fact about past runs, not a model's opinion of itself. It stays inside `.git` because the runs it summarises can be company work (floor 3). |
| 50 | Profile thresholds: overall accepted-step rate ≥ 0.9 is `strong`, < 0.6 is `light`; fewer than 5 entered steps or an unknown model is `standard` | Fixed numbers, written before any data, so the profile cannot drift toward what a run wanted. Five steps is the least that says anything. |
| 51 | The model ladder is advice: the escalate card names the next rung; `review` steps always go to the top | No host lets a hook switch models mid-session today. Naming the rung turns "try a stronger model" into a fact the human or host can act on; independent review keeps the strongest reviewer. |
| 52 | `HARNESS_OS_PROFILE` forces a profile; an unknown value is ignored | A human can pin the guidance level while profiles are still thin. Ignoring a bad value keeps the hook fail-open. |
| 53 | The language gap (full-flow rate by language, spread in percentage points) is reported next to the release bar, not added to it | The bar was frozen before any runs (decision 29). The gap is the phase 3 exit metric and is tracked release over release. |
| 54 | Hosts get a `SessionStart` hook too | It records the model at the start of the run (for profiles and the ladder) and shows the card where a session resumes mid-SOP. |
