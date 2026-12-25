# Workflow Runtime

Harness uses workflow state to **observe, explain, and remind about semantic contracts**. It is not a numeric-budget scheduler, and reminder-only mechanics do not make MUST obligations optional.

## Product rule

The runtime follows **minimal rails, maximum freedom**:

- routing **MUST** establish the selected/deferred topology and normalized knowledge signals for ordered requirement composition;
- workflow state records useful evidence and unresolved obligations without becoming a cognitive lock;
- selected-topology required obligations and applicable skill core contracts are semantic **MUSTs**;
- the agent **MUST** verify before claiming completion and use the single user-visible Harness Status at required phase boundaries for non-trivial work;
- verification hooks may only remind when evidence is missing, but the semantic verification obligation remains **MUST**;
- Tier-3/team broad mutation **MUST** resolve isolation disposition: verified linked worktree or explicit degraded fallback;
- iteration, revision, replan, and worker counts are **MAY** planning hints only.

Those cognitive workflow conditions **MUST NOT** trap a session or require a reset command.

A semantic MUST is not the same thing as a hard runtime lock. User-visible status, active-binding obligations, and verification-before-claim can remain mandatory agent contracts while host hooks observe or remind on a best-effort basis. Do not downgrade a semantic obligation to optional advice merely because the host cannot block it.

The unified status shape uses a visible Markdown hierarchy:

```md
### 🚦 Harness Status

- **Current:** <what is being done now>
- **Read / Evidence:**
  - <important file/source/evidence read or confirmed>
  - <another item when multiple evidence items improve scanability>
- **Next:** <next intended action>
- **Risk / Blocked:** <only when materially applicable; omit otherwise>
```

Keep one short evidence item inline; use nested evidence bullets when multiple items improve scanability. Emit it before substantive execution, after major phases, on material direction changes, at meaningful long-running phase boundaries, and before final completion.

The explicit hard boundary is:

**User/host permission and dangerous-action approval** — authorization boundaries such as the action gate.

Zoom-out is agent-initiated. An agent may reassess at the first meaningful
signal or later; productive iteration may continue when attempts add evidence,
narrow the cause, and justify the next check.

## Runtime flow

```mermaid
flowchart TD
  Route["Route and resolve the selected workflow contract"] --> Execute["Execute with model-chosen tactics"]
  Execute --> Observe["Observe edit, verification, and stage evidence"]
  Observe --> Remind["Emit reminders when evidence is weak"]
  Remind --> Complete["Complete when required obligations resolve"]
  Observe --> Signal["Evidence conflicts with an assumption or leaves the next check unclear"]
  Signal --> Reassess["Agent may choose approach-reassess at the first meaningful signal"]
  Observe --> Productive["Attempts add evidence or narrow the cause"]
  Productive --> Continue["Productive iteration may continue with a justified next check"]
```

There is no `budget-exhausted -> blocked -> reset-budget` lifecycle.

## Numeric MAY hints

Router plans may still expose values such as:

- `maxIterations`
- `maxRevisionRounds`
- `maxReplans`
- `maxWorkers`

These are **MAY planning hints**, useful for prompts, diagnostics, or planning. Runtime hooks do not maintain authoritative counters, reserve mutation capacity, or reject the Nth event.

A long loop **SHOULD** produce a message such as:

> Iterative work is getting long; verify assumptions or consider re-planning.

It **MUST NOT** create a lock.

## Mutation observation

The previous mutation-probe subsystem and `.mutation-probes.lock` were removed by #190. Shell classification is now best-effort evidence for reminders. A false positive/negative must not deadlock work.

Direct edits can still update `lastMutationAt`. Shell outcomes can update handoff evidence heuristically. Missing or ambiguous evidence degrades reminder quality, not execution availability.

## Completion

`workflow-stop-gate.js` and `verification-remind.js` are reminder surfaces. When verification or team stage evidence is incomplete they report the missing evidence and return success to the host.

On Claude Code only `verification-remind.js` reaches the model. It sends `additionalContext`, which continues the turn when a file changed after the last recorded check, once for each version of that file. It stays silent while a stop hook already continues the turn. `workflow-stop-gate.js` writes to stderr there, which the host keeps in the transcript and does not show to the model ([#758](https://github.com/dyphn1/Harness-everything/issues/758)).

A workflow may retain `blocked` as a descriptive status recorded by the controller or legacy state, but workflow hooks do not use that value as a persistent execution lock.

## Team and worktrees

Any present `requiredBindings` or `optionalBindings` declaration MUST be an array. Omitted declarations and empty arrays are supported; `null`, objects, strings, booleans, and numbers are rejected before a requirement plan changes workflow state, including fragments without `stepType`.

When a team topology is selected, its stage graphs, dependencies, write sets, objective checks, synthesis barrier, and required verifier are semantic **MUSTs**. `maxWorkers` remains a **MAY** planning hint and no longer chunks ready stages as a hard concurrency cap.

Requirement steps and team stages may declare required/optional skill or reference bindings. Runtime output exposes only the active single-agent step or dependency-ready team stages. A successful team check with unresolved bindings records `binding-unresolved`; after dispositions resolve, the exact check must be rerun before the stage passes. Unknown/unavailable bindings remain visible, while full-workflow hooks and Stop remain fail-open reminders. The explicitly selected Codex compact profile defers full composition for eligible bounded tasks and can request one host continuation for missing objective verification (§ Codex CLI compact profile in [routing](routing.md#codex-cli-compact-profile)). A binding disposition is auditable agent evidence, not proof that a host actually loaded or followed the referenced document.

Evidence selection never rewrites acceptance or binding strength. For behavior-change, keep `tdd` required; for verification, keep `change-verify` required. Put authoritative acceptance in existing requirement text or a stage `passCondition`, and put the correlated check evidence in the existing evidence/check record. If no full scored report is required, record `Full scored report — N/A because …` there; this applies only to the report and cannot turn a required binding or acceptance check into `not-needed`. Evidence demonstrates acceptance, while templates and tactics remain flexible.

### Adaptable example: documentation without behavior

Use the doc-change path when the requested outcome is a clearer contract and does not change runtime behavior. For example, #663c01 (`e33e3c1c`, accepted base `42ba8961`) clarified that `tdd` remains required for behavior changes while an unnecessary full scored report is recorded as N/A with a reason. Its pre-change source audit found a contradiction: Expected Output demanded the report unconditionally while Verification made it conditional. That is a document gap, not a behavioral RED. The verified checks were `npm run test:consistency`, `npm run test:references`, `node ci/skills-isolation-packaging.test.js`, and `waza tokens count` (490/500 tokens); the approved extract records no full scored TDD report.

For a document control, remove a required reference or section from the candidate: a failed reference/section check remains a failure even if prose review is favorable. Restore the item and rerun the same check; record both outcomes against that criterion. If the requested wording exposes a newly testable behavior, split that requirement onto a behavior-change step, keep `tdd` required there, and establish behavior-specific RED, GREEN, and relevant regression evidence. These controls are illustrative; select checks from the actual source requirements and record only checks that ran. State the verified scope and residual limits, since a finite suite or a complete applicable-evidence score does not prove every possible behavior.

For Tier-3/team broad mutation, isolation disposition is a semantic **MUST**: use/reuse a verified linked worktree, or record an explicit degraded fallback when isolation is unavailable or the user explicitly chooses to stay in place. Missing isolation is surfaced prominently, but Harness-owned cognitive workflow hooks do not turn it into a self-deadlocking runtime state.

## Legacy state

Existing sessions may contain `budget.state = "budget-exhausted"`, old counters, or mutation-probe files from earlier versions. Current runtime code treats the budget API as MAY-planning compatibility only and creates no new mutation-probe state.

Starting a fresh session remains the cleanest way to discard old evidence, but it is no longer required to recover from numeric budget exhaustion.

## Agent hand-off files

When one agent hands another a work order, the file is generated by `scripts/handoff-write.js` so the format cannot drift, and its first bytes are a short YAML header that predictor reads as its only input (#409 L0). The YAML subset is flat scalars and flat lists; the generator and parser are dependency-free. Keep the header within 2 KB.

```yaml
---
harness-handoff: 1
kind: implement
title: Cache fix
summary: Keep the read cache warm across restarts
writes: [a.js, b.js]
gate: node --test passes
report: reports/R.md
---
```

- `new --kind <implement|test|review|design|question|answer> --title "<text>" --summary "<≤200 chars>" --out <file.md> [--writes a,b] [--gate "<text>"] [--report <path>]` writes the header plus empty `## Scope anchor`, `## Task`, `## Write-set`, `## Verification` and `## Report` sections and a trailing pending-status comment.
- `header <file.md>` prints the header as JSON; `check <file.md>` validates the kind enum, the ≤ 200-character summary, the ≤ 2 KB header and unknown keys. Both read at most the first 2 KB and fail clearly when the header is absent or invalid.

## Testing contract

Regression tests **MUST** prove:

- reminders fire when relevant;
- commands/Stop remain available;
- no mutation-probe lock or reservation state is created;
- `exec_command` verification can update `lastVerifyAt`;
- reassessment is available at the first meaningful signal;
- productive iteration may continue when attempts add evidence or narrow the cause;
- no recurrence counter, reflection token, compulsory report, reset, or escalation state is created;
- permission/dangerous-action boundaries remain separate and intact.
