# Semantic Contracts and Safety Boundary Diagnostic Flows

Harness deliberately separates **semantic obligation strength** from **mechanical enforcement** and from **authorization/safety boundaries**. Canonical MUST/SHOULD/MAY definitions live in [philosophy.md](../overview/philosophy.md#contract-strength-must--should--may).

## Classification

| Mechanism / obligation | Semantic strength | Runtime behavior | Hard block? |
|---|---|---|---|
| Workflow routing / selected topology | **MUST** resolve required obligations | Observe/remind about unresolved lifecycle evidence | No |
| Active required skill/reference binding | **MUST** load/resolve before its step passes; applicable skill core contract **MUST** be followed | Step/stage contract records declared binding dispositions; active paths only | No |
| Iteration/revision/replan/worker numbers | **MAY** guide planning | Planning hints only | No |
| Verification before claim | **MUST** | Stop reminds once for each unverified edit when evidence is missing; on Claude Code and Codex the turn goes on once for it | No |
| Boundary guard / huge-noisy context | **SHOULD** narrow reads/searches | Warn | No |
| Destructive overwrite target inspection | **MUST** establish current state | Depth guard reminds/fails open on mechanism errors | No |
| Tier-3/team isolation disposition | **MUST** resolve worktree or degraded fallback | Warn when unresolved | No |
| Subagent declared scope / unexpected writes | **MUST** respect and reconcile | Report ambiguous/out-of-scope changes | No |
| Commit scope | Staged diff review **MUST**; split unrelated concerns **SHOULD** | Reminder about large uncommitted changes | No |
| Team stage/check/synthesis/verifier | **MUST** when selected | Record pass/fail/ambiguity/dependency evidence and remind | No |
| Zoom-out reassessment | **MAY** reassess at the first meaningful signal or later; productive iteration may continue when attempts add evidence or narrow the cause | Agent-directed guidance | No |
| Action/permission gate | Approval **MUST** precede governed side effects | Host/user authorization | **Yes — trust boundary** |

## Voluntary reassessment

```mermaid
flowchart TD
  Signal["First meaningful signal or later"] --> Decide{"Would reassessment improve the next step?"}
  Decide -->|Yes| Review["Revisit goal, assumptions, and evidence"]
  Decide -->|No| Continue["Continue with a justified next check"]
  Review --> Continue
```

An agent may reassess at the first meaningful signal or later. A run may
continue when attempts add evidence, narrow the cause, and justify the next
check. Neither a failure count nor review history forces a pause.

## Workflow reminders

A workflow may be marked `blocked`, `failed`, or carry legacy `budget-exhausted` evidence. Those states are useful diagnostics but no longer cause `workflow-remind.js` to reject mutation.

Missing verification at Stop also produces a reminder and no lock. On Claude Code and Codex the text only reaches the agent when the turn goes on, so the turn continues once for each edited version of a file, and never twice in a row. On Codex this needs a transcript that shows the unchecked change; without one this hook stays silent. The compact profile (`HARNESS_CODEX_PROFILE=compact`) has its own Stop hook, which asks once for a requested change without evidence of a check, also when the transcript is missing or too large.

## Why #190 removed hard workflow enforcement

The previous numeric enforcement required mutation probes, stale-probe recovery, shared counters, exact-limit exceptions, shell classification, reset controllers, and a filesystem lock. #190 removed that chain instead of hardening it.

The design test is simple:

> If observing a semantic obligation would require another lock, lease, heartbeat, counter-recovery protocol, or parser exception, use a reminder instead. The reminder changes the **mechanism**, not the obligation's MUST/SHOULD/MAY strength.

## Troubleshooting

When a Harness message appears:

1. If it is a **Reminder**, use the evidence to improve the next action, but there is no Harness reset needed.
2. If evidence suggests a fresh diagnosis would improve the next step, an agent may choose approach-reassess; productive iteration may continue when attempts add evidence or narrow the cause.
3. If it is an **action/permission** decision, follow the host/user approval flow.
4. Do not edit Harness state files merely to recover from a numeric workflow limit; those limits are no longer enforced.
