# Router Workflow Plan Contract

Issue #85 separates three decisions that were previously conflated:

```text
Tier / risk classification
        + execution topology
        + optional capabilities
```

The router is a planner. It emits a versioned, deterministic plan but does not execute tools, spawn agents, create workspaces, write memory, enforce approvals, or retry failed execution.

## Phase 2 flow

```mermaid
flowchart TD
    U[User prompt + host/task context] --> C[Tier / risk classification]
    C --> S[Task-shape normalization]
    S --> X{Explicit user strategy?}
    X -- yes --> O[Honor choice unless contradictory prohibition]
    X -- no --> H{Routing healthy?}
    H -- no --> D[deferred strategy + degraded fallback]
    H -- yes --> W{Durable reusable specialists?}
    W -- yes --> MW[team-workspace]
    W -- no --> P{Independent + read-only/disjoint?}
    P -- yes --> FP[team-parallel]
    P -- no --> T{Tier}
    T -- Tier 1 --> DS[solo-direct]
    T -- Tier 2 --> IS[solo-iterate]
    T -- Tier 3 --> FS[team-staged]
    T -- unclassified --> DU[deferred strategy]
    O --> F[Capability/budget fallback pass]
    MW --> F
    FP --> F
    DS --> F
    IS --> F
    FS --> F
    DU --> F
    D --> F
    F --> G[Orthogonal actionGate / memory / verification modifiers]
    G --> K[prompt-route consumes structured plan]
```

`unclassified` is not a synonym for Tier 1 or `solo-direct`. Missing classification evidence leaves strategy selection deferred, while independent risk signals such as `actionGate` are still evaluated.

## Structured transport

`tier-classify.js` keeps human-readable output for compatibility and writes the machine-readable contract to a per-invocation side-channel path supplied by `prompt-route.js`. The kernel validates and consumes that contract; it does not scrape tier or strategy from text.

If the structured contract is missing or invalid, the kernel emits a degraded/unclassified contract rather than silently choosing Tier 1/direct execution.

## Deterministic strategy vocabulary

| Strategy | Selection rule | Key invariants |
|---|---|---|
| `solo-direct` | Tier 1 bounded/trivial task | scope lock, verify before claim |
| `solo-iterate` | Tier 2 ordinary diagnosis/TDD/tool loop | objective verification, advisory iteration guidance |
| `team-staged` | Tier 3 dependent work or parallel independence not proven | stage contracts, cold verifier |
| `team-parallel` | Tier 3 with explicit independent workstreams and read-only/disjoint write scope | stage contracts, parallel scope contract, synthesis barrier |
| `team-workspace` | durable multi-session task needing reusable specialists | workspace state, handoffs, stage contracts, cold verifier |

Tier 3 alone never implies a persistent workspace. Likewise, an `independent` label alone is insufficient for `team-parallel`: the write set must also be `read-only` or `disjoint`.

The Phase 2 `solo-iterate` plan exposes **8 iterations** as advisory planning guidance, not a machine-enforced stop. The existing `loop-awareness` obligation covers stagnation; an agent may start a approach-reassess at the first meaningful signal, and productive iteration may continue at any attempt.

## Explicit user choice and prohibitions

The task-shape contract records:

- an explicit requested strategy, when named;
- an explicit team behavior-profile request; legacy aliases `haiku`/`sonnet`/`opus` are delegated to `team-run/scripts/model-selector.js`;
- prohibitions such as no team, no subagents, no parallel execution, or no workspace.

Explicit choices override derived topology. Contradictory choice + prohibition is visible as a blocked fallback rather than silently guessing which instruction to ignore.

## Host capability and budget fallbacks

Host capabilities can be supplied in hook context (`hostCapabilities`) or deterministic environment inputs. Unknown capability remains `unknown`; only known unavailability causes fallback.

Examples:

- missing parallel calls or `concurrency: 1` serializes `team-parallel` to `team-staged` with a `reduced/serialized` fallback;
- unavailable subagents may reduce staged execution to visible inline execution;
- missing durable state for a required multi-agent workspace is `blocked`, not silently downgraded;
- Team profile choice is independent of runtime-model availability; host-specific model floors are advisory and recorded by team rather than blocking routing;
- a required `actionGate` with known unavailable hook capability is `blocked`.

Fallbacks carry deterministic reason codes.

## `actionGate` is orthogonal to strategy

Irreversible or external side-effect intent (for example destructive database changes, force push, production deploy, publish, payment, or external send) adds:

```json
{
  "actionGate": {
    "required": true,
    "reasonCodes": ["irreversible-action"],
    "approver": "rule-or-human",
    "disposition": "pending-approval"
  }
}
```

This does not choose a topology and does not itself enforce the gate. Phase 5 owns PreToolUse enforcement. The router only declares the invariant so any eventual executor must preserve it.

## Invariants vs knowledge signals

`requiredInvariants` and `knowledgeSignals` have separate roles. Invariants state semantic MUSTs; normalized knowledge signals help decompose requirements but never select document paths. `suggestedSkills` remains an empty compatibility field and is not populated from topology or keywords.

Examples:

- `loop-awareness` and `objective-verification` are mandatory for `solo-iterate`, on top of the base `scope-lock` and `verify-before-claim`;
- TDD and change-verify bindings are declared on behavior-change and verification steps, respectively;
- `stage-contracts` and `cold-verification` are mandatory for team topologies;
- domain skills and references are bound only to steps that need them;
- `team-workspace` selects durable workspace behavior without globally loading a skill path.

There is no universal `TODO → TDD → verification` pipeline.

## Step types

The allowed step types are the entries of `hooks/scripts/lib/step-types.json`. The list below is rendered from that registry and checked against it by `ci/routing-step-type-docs-consistency.test.js`; examples elsewhere may name a subset.

<!-- step-types:start -->
- `behavior-change` — required bindings: `tdd` — forbidden bindings: none
- `commit` — required bindings: `git-commit` — forbidden bindings: none
- `doc-change` — required bindings: none — forbidden bindings: none
- `perf-change` — required bindings: `perf-iterate` — forbidden bindings: none
- `review` — required bindings: none — forbidden bindings: `tdd`
- `verification` — required bindings: `change-verify` — forbidden bindings: none
<!-- step-types:end -->

`doc-change` is declared-only: a plan author chooses it explicitly, and router classification, keyword routing and predictor never infer or insert it. It has no default bindings, and an explicitly declared `tdd` binding stays legal. Mixed documentation and code work is written as ordered `doc-change` and `behavior-change` steps, and one shared verification step may verify both.

`perf-change` is declared-only as well: work that only makes a hot path faster, with the same behavior. Its binding [perf-iterate.md](perf-iterate.md) holds the loop. A new feature, a cold path and a bug fix stay `behavior-change`.

Old runtimes reject a persisted non-team `doc-change` plan visibly at the controller and Stop boundaries (`planning:steps-invalid`). The old retained router does not show that rejection: it shows no active step. Persisted bytes are not renamed or reset. Inert team planning metadata is not rejected by old runtimes, because step bindings are disabled there.

Registry revisions: binding defaults and required/forbidden binding policy are materialized when a plan is recorded and are not reapplied on ordinary load. Existing typed plans must still reference currently registered step types; removing a type can invalidate a plan rather than migrate or waive its stored bindings. A policy fingerprint or migration path is future work and is not implemented today.

## Binding and disclosure rule

Each ordered requirement or team stage may declare `requiredBindings` and `optionalBindings` by stable id and concrete repository-relative path. Only the active requirement or dependency-ready stage exposes its paths. Required bindings must resolve before that step/stage passes; unknown required bindings remain visible and unresolved. Future-step paths and keyword-matched documents are never preloaded.

For single-agent steps, `workflow-control.js start`, `binding`, and `step` return command templates for resolving the current binding and passing the active step. Retained workflow reminders print the same commands. Record the binding evidence before the step disposition; the next step and its paths are disclosed only after the current step passes.

In typed-step mode, the aggregate `execute` and `verify` obligations resolve from their corresponding passed steps. A verification-only plan records an explicit no-execution disposition for `execute`; it still requires the verification binding, step evidence, and objective check.

## Determinism rule

The structured contract contains no timestamp, random plan identifier, temporary path, or runtime-only noise. The same normalized task inputs plus the same host capability/config state serialize to byte-equivalent JSON.

Derived estimates remain visibly derived fields. Unknown host/task facts remain `unknown`; the router must not invent capability or state evidence.
