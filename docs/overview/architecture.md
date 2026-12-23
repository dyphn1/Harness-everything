---
role: reference
status: active
---

# Harness Architecture

This document describes Harness runtime architecture and integration boundaries. Current host capability/evidence claims are centralized in [platform-capabilities.md](../hosts/platform-capabilities.md); package wiring is not live-host proof.

## Architectural Overview

Harness is a **behavior and workflow observer/router**, not a universal fixed workflow or scheduler. The router chooses a useful topology; the model remains free to adapt execution.

The minimal kernel establishes:

- scope/tier before mutation,
- a selected workflow topology as a semantic execution contract when task evidence supports one,
- ordered requirement decomposition and step-scoped knowledge bindings,
- objective evidence before completion,
- agent-initiated reassessment when evidence warrants it, while productive work can continue,
- explicit warnings/degraded/escape evidence instead of silent workflow deletion;
- one mandatory user-visible Harness Status protocol for non-trivial work, independent of execution topology.

> **Contract-first lifecycle; flexible reasoning/implementation and execution.**
>
> Active required bindings and selected-topology obligations are semantic MUSTs; keyword signals are planning inputs, and unrelated future bindings stay undisclosed.

This avoids both extremes: no universal Tier-2/Tier-3 pipeline and no maze of self-deadlocking cognitive gates.

```mermaid
flowchart TD
    U([User Request]) --> B[Session bootstrap / environment]
    B --> K[prompt-route.js]
    K --> T[tier-classify.js<br/>classification + task shape]
    T --> P[Structured workflow plan]
    P --> A{Strategy selected?}
    A -- No / deferred --> D[Preserve invariants<br/>choose smallest justified workflow]
    A -- Yes --> C[ACTIVE workflow contract]
    C --> Reqs[Decompose ordered requirements]
    D --> Reqs
    Reqs --> Bind[Bind skills/references per step]
    Bind --> X[Execute active step/stage]
    X --> V{Required stage/check resolved?}
    V -- Yes --> Done[Evidence-backed completion]
    V -- No --> R[Diagnose / bounded re-plan]
    R --> X
    R -- topology cannot cover scope --> Esc[Evidence-backed escape<br/>uncovered scope only]
```

### Router responsibilities

`prompt-route.js` is the public runtime entry. It consumes the structured classifier contract and exposes:

- tier + rationale,
- selected/deferred execution strategy,
- required invariants,
- normalized knowledge signals for planning, not document selection,
- bindings only for the active step or dependency-ready team stage,
- the internal routing checkpoint,
- the semantic workflow contract.

The router does not tell the model *how* to solve each stage. It decides what lifecycle shape is required. `solo-direct`, `solo-iterate`, `team-staged`, `team-parallel`, and `team-workspace` remain deliberately small, non-overlapping topology choices.

### User-visible status protocol

Non-trivial work MUST expose one stable, scannable Markdown progress shape to the user:

```md
### 🚦 Harness Status

- **Current:** <what is being done now>
- **Read / Evidence:**
  - <important file/source/evidence read or confirmed>
  - <another item when multiple evidence items improve scanability>
- **Next:** <next intended action>
- **Risk / Blocked:** <only when materially applicable; omit otherwise>
```

Use nested evidence bullets when multiple items would otherwise become one dense sentence. The agent emits the status before substantive execution, after major phases, on material direction changes, at meaningful long-running phase boundaries, and before final completion. The router checkpoint feeds this status as internal source state but is not a second user-facing template.

This is a semantic contract, not another cognitive lock. Hook-capable hosts may observe or remind about compliance; instruction-only hosts still receive the MUST contract without pretending they can mechanically enforce it.

### Step-scoped knowledge vs. topology execution

Keyword/domain matches are planning signals, not skill/reference paths. Requirement composition declares bindings on ordered steps; only active bindings are disclosed. A required skill binding MUST be read and its applicable core contract followed before the step passes. Unknown/unavailable paths remain visible and unresolved, while unrelated and future-step knowledge is not preloaded.

The selected topology is a semantic lifecycle contract, not a persistent execution lock. Required obligations MUST resolve; implementation tactics MAY adapt.

### Runtime workflow state

On host paths that can persist it, `prompt-route.js` records session-scoped `workflow-run.json` with the selected strategy and lifecycle state. Prompt text is not persisted; only a content hash is retained for correlation.

For selected team topologies on Claude:

- `workflow-remind.js` observes supported mutation/worktree/team state and emits reminders;
- Team owns stage contracts, `dependsOn`/`writeSet`, validated execution batches, objective per-stage checks, synthesis, cold verification, and bounded re-plans;
- `workflow-stop-gate.js` reports unresolved stage/verification evidence without rejecting Stop;
- `workflow-control.js` records explicit lifecycle/audit decisions and active step/stage binding dispositions; numeric budgets are no longer authoritative control state.

Other topologies use their own applicable mechanisms: MAY-level loop-awareness planning hints, regular verification stop-gates, action gates, and task-specific skills. Mechanism coverage is not assumed identical across hosts.

### Scoped runtime advisories and capabilities

Two kernel mechanisms annotate plans without creating hard workflow enforcement:

- **Ensemble policy (`harness-everything/scripts/ensemble-select.js`):** optional selection is a **MAY** capability, not a separate topology. It is selected only when uncertainty is high (or stakes are high) **and** the task asks for comparable outputs or preserves explicit disagreement **and** the selected strategy is already `team-*`. Creative generation, mechanical bulk work, an explicit user prohibition, unavailable subagents, or a blocked base plan force exclusion. Once selected, preserving disagreement, using an independent verifier, and honoring the plan's ensemble invariants are **MUST** obligations. Covered by deterministic mechanism tests; no live-host effectiveness claim follows from the annotation alone.
- **Single-use memory capability (`prompt-route.js#issueMemoryCapability`):** when the selected plan permits memory writes, the router issues one capability token bound to `sessionId`/`workflowId` with a stored SHA-256 hash (`memoryAuthorization`, coordinator-only writer role, `usedAt` tracking). Plans with `memory.write === 'none'` receive no capability. This binds a memory write to the workflow that authorized it; it is not a general credential and proves nothing about a live host honoring the binding.

### PreToolUse guard trio and denied-mutation probes

On the Claude hook path, three narrowly scoped `PreToolUse` guards sit alongside the workflow/action gates. **All three are advisory and fail open — none of them can reject a tool call.** The mechanism that still performs real `exit(2)` hard blocking on this hook is `action-gate.js` (see "Claude Code" below), not this trio.

- `context-read-remind.js` (Grep/Glob/Read): warns about very large reads and noisy search roots; it fails open.
- `file-overwrite-remind.js` (Write): reminds when an existing file would be overwritten without prior inspection. The semantic obligation to establish current target state before destructive overwrite is a **MUST**; the hook itself stays fail-open. New files are unaffected.
- `change-size-remind.js`: estimates working-tree context pressure from `git status`/`git diff --numstat` so later stages can compact or halt before lost-in-the-middle degradation.

Shell mutation observation is best-effort evidence for reminders. The old mutation-probe reservation/lock subsystem, and the hard `exit(2)` blocking `context-read-remind.js`/`file-overwrite-remind.js` previously performed, were retired by [#190](https://github.com/dyphn1/Harness-everything/issues/190), which reclassified every Harness-owned *cognitive* workflow gate (this trio, plus `verification-remind.js`, `subagent-scope-check.js`, `commit-atomic-remind.js`, `workflow-remind.js`) as a non-blocking reminder. #190 explicitly kept user/host permission and explicit dangerous-action approval boundaries — i.e. `action-gate.js` — out of scope and still enforced.

## Integration Touchpoints

Harness aligns to each host's actual lifecycle/tool APIs. Shared skill text defines a contract; only supported host mechanisms can mechanically block or observe particular transitions.

### Runtime state vs. skill content

Runtime state includes hook metadata, workflow lifecycle, handoff/verification evidence, and WAL-style session state. Skill content is independently discoverable and remains useful on instruction-only surfaces.

### Claude Code — hook observation plus explicit safety boundaries

The installer configures native lifecycle hooks and project skills.

- `SessionStart`: bootstrap/restoration.
- `UserPromptSubmit`: kernel routing + semantic workflow contract.
- `PreToolUse`: workflow/boundary/depth/scope reminders (all advisory, fail-open), plus the separate `action-gate.js` permission boundary.
- `PostToolUse`: outcomes, state, stage checks.
- `Stop`: action-gate audit plus non-blocking workflow/verification reminders.

Cognitive workflow contracts (boundary/depth/scope/commit/workflow guards) are made observable, not hard-enforced — [#190](https://github.com/dyphn1/Harness-everything/issues/190) downgraded their `exit(2)` blocking to reminders. `action-gate.js` remains the explicit user/host permission and dangerous-action safety boundary. The former Rule-of-3 counter and forced approach-reassess path are retired under [#394](https://github.com/dyphn1/Harness-everything/issues/394).

### OpenCode — V2 plugin API, scoped live verification

Harness supports the **OpenCode V2 plugin API only**; OpenCode 1.x / V1 is unsupported (#453). Tested V2 live observations cover one isolated `2.1.4` (macOS 26.6.2) [V2 lifecycle trace](../../benchmarks/results/live-host/opencode-2026-11-24-v2-lifecycle/README.md) (V2 default-export load, V2 tool hooks, V2 event envelope + `session.execution.succeeded`, and completion → verification → reminder delivery on a long-lived server; standalone `opencode run` exits before verification finishes), alongside `2.1.3` macOS server-log load-only and `2.1.4` macOS limited [session workspace trace](../../benchmarks/results/live-host/opencode-2026-11-15-workspace/README.md); router/context injection, observations, ledger lessons, session create/delete reset, cancellation, and a validated minimum patch version remain unverified.

**Historical / unsupported V1 evidence:** the retained [OpenCode evidence](../../benchmarks/results/live-host/opencode-2026-09-16/README.md) documents **project-scope `.js` loading and edit/verification state on OpenCode 1.18.31 (macOS)**. It is preserved as historical/unsupported evidence only and does not establish current V2 capability. The final snapshot is **post-reset**. The old hard-lock was an **interactive observation** with **no retained blocked-tool trace**; reflection was **operator-seeded** and then agent-rewritten. The former third-failure reflection and hard-lock paths are retired under [#394](https://github.com/dyphn1/Harness-everything/issues/394); the snapshot does not establish current host behavior. Global scope, npm-package installation, and other OpenCode versions remain unverified.

This evidence predates #190 and does not establish behavioral effectiveness of the current contract-first lifecycle.

### Cursor — skills plus advisory rules

Cursor receives project skills and advisory rules. The semantic workflow contract can be stated, but unsupported lifecycle transitions are not mechanically enforced.

### GitHub Copilot agent surfaces — skills plus advisory instructions

Copilot receives Agent Skills/repository instructions. No Harness-specific live hook-enforcement claim is made from repository text alone.

### Codex / local OpenAI plugin

Codex has multiple distinct Harness surfaces:

- The general `--codex` installer writes repo-scoped `.agents/skills/` plus `AGENTS.md`; when consumed only as instructions, the same semantic contract is instruction-delivered without a hard-enforcement claim.
- The **Codex / local OpenAI plugin** under `plugins/harness-everything/` packages canonical skills plus session/prompt/supported-tool/subagent/stop hooks. The package includes workflow-remind adapters, but this is mechanism/package evidence until a live Codex session proves loading/firing.
- The public OpenAI **Skills-only** artifact excludes local `.codex-plugin` lifecycle hooks; it carries reusable workflow knowledge, not local hard gates.

Do not infer Claude parity from package similarity.

### Continue.dev — rules documented, standalone discovery uncertain

Continue uses native rule files; standalone skill discovery remains separately bounded by the capability matrix.

### Hermes Agent — trusted skills plus advisory context

Hermes uses trusted project/global skill surfaces plus advisory context. Trust/loading and lifecycle enforcement remain host-specific.

## Team Execution Architecture

Team is the execution owner for selected `team-*` topologies.

```mermaid
flowchart TD
    P[Selected team plan] --> M[Stage map<br/>dependsOn + writeSet]
    M --> B{Validated batch?}
    B -- No --> Block[Blocked / re-plan]
    B -- Yes --> W[Named workers]
    W --> C[Objective stage checks]
    C --> S[Synthesis barrier]
    S --> V{Verification pass?}
    V -- Yes --> D[Delivery evidence]
    V -- No --> R{Re-plan budget remains?}
    R -- Yes --> M
    R -- No --> Block
```

The orchestrator coordinates lifecycle and evidence; scope drift is reported for review rather than turned into a cognitive deadlock.

## Cognitive OS and Skill Mesh

The Cognitive OS remains a reasoning policy:

```mermaid
flowchart LR
    D[Discover] --> T[Think]
    T --> Y[Try]
    Y --> S[Summarize]
    S --> R[Record]
    S -- insufficient evidence --> T
    Y --> A{Would reassessment improve the next step?}
    A -->|yes; agent chooses| Z[Agent-initiated Zoom Out]
    A -->|no; next check is justified| Y
    Z --> T
```

A domain skill may define RED/GREEN/REFACTOR or another local lifecycle. The selected Harness topology supplies the outer execution contract; domain skills supply tactics/stages when applicable.

## Security and Data Locality

1. **No Harness telemetry service:** project code/state is not uploaded by Harness runtime scripts.
2. **Credential protection:** credentials remain human/host controlled.
3. **Small mechanism surface:** hooks **SHOULD** remain fast and auditable.
4. **Explicit enforcement labels:** instruction, mechanism, and live evidence are distinct.
5. **Deterministic regression:** workflow/routing/hook contracts are executable CI gates.
6. **No silent widening:** workflow escape cannot widen authorization, permissions, or external side effects.

## Validation Boundary

Validation is layered:

- syntax/reference/package checks prove package integrity;
- routing tests prove plan and workflow-contract semantics;
- mechanism tests prove supported hook/plugin behavior;
- live-host evidence proves a specific host actually loaded/fired the mechanism;
- paired behavioral evaluation (#71) is required before claiming the new lifecycle improves outcomes.

The architecture diagrams are part of the contract. A runtime orchestration change must update these docs and tests in the same change.
