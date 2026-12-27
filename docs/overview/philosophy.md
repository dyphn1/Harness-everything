# Harness Philosophy

Harness starts from the cognition gap: **a model fails when its picture differs from reality, and its own checks share that picture.** The [overview](README.md) states the goal, and [sources](sources.md#the-gap-between-a-person-and-an-agent) names the terms.

One case is a strong model that believes a task is already clear and drops a process obligation. Harness therefore separates reasoning freedom from workflow reliability. It does not prescribe the model's chain of thought or force one giant pipeline. Instead, it establishes the smallest applicable lifecycle contract and lets the model choose how to satisfy it.

The mechanism/enforcement boundary remains platform-specific; see [Platform Capability Matrix](../hosts/platform-capabilities.md). A semantic contract can be mandatory even when an instruction-only host cannot mechanically block every violation, so contract strength and host enforcement evidence must be reported separately.

## Core Philosophy: Constrain Lifecycle, Not Reasoning

1. **Reasoning autonomy remains high.** The model chooses implementation technique, tools, decomposition details, and tactics inside the selected workflow.
2. **Selected lifecycle obligations are contracts, not advice.** Once a topology is selected, its required invariants, stages, checks, synthesis barriers, and verification obligations are semantic MUSTs. The model remains free to decide how to satisfy them.
3. **Knowledge is step-scoped.** Normalized keyword signals help requirement composition but do not select documents. Ordered steps declare required/optional skill or reference bindings; active required bindings MUST be read and their applicable core contracts followed before the step passes.
4. **Escape is conditional, not default.** If the selected workflow genuinely cannot represent part of the task, record the uncovered scope and evidence, then allow model-defined handling only for that uncovered portion.
5. **Mechanisms do not define obligation strength.** Hooks/plugins may observe, remind, or mechanically block where the host supports them, but a missing blocking mechanism does not downgrade a semantic MUST to optional advice.

This principle can be summarized as:

> **contract-first lifecycle; flexible reasoning/implementation inside it; evidence-backed escape only where the workflow does not cover the task.**

The principle serves the goal above and does not make the model less capable. It keeps the picture complete when the model feels sure: confidence must not silently delete engineering obligations such as verification, bounded re-planning, stage checks, documentation checks, or safety gates when those obligations are applicable.

## One-Way and Two-Way Doors

| Door | Examples | What Harness does |
|---|---|---|
| **One-way:** cannot be taken back | delete without a copy, send a secret, publish, change who has access | stops and asks; a yes holds for that action in that session |
| **Two-way:** can be taken back | a memory rule, a draft, a local commit, a label | lets it happen, shows what matters, and repairs later |

A stop in front of a two-way door costs time and protects nothing. Principles and memory rules are two-way doors: they are not bound to a session. They are reviewed once a month, and two of them must not contradict each other.

## Contract Strength: MUST / SHOULD / MAY

Harness uses three semantic strengths. Recommendation-style language is the last choice, not the default for important behavior.

| Strength | Meaning | Typical use |
|---|---|---|
| **MUST** | Skipping the obligation violates the Harness semantic contract. Host enforcement may still be reminder-only. | routing, active required binding resolution, applicable skill core contracts, selected-topology obligations, verification-before-claim, status, scope/safety/authorization evidence |
| **SHOULD** | The default is expected, but a concrete evidence-based exception is legitimate. | ordinary isolation, targeted editing, splitting mixed commit concerns, context-size/noisy-search discipline |
| **MAY** | Optional optimization/capability. Omitting it needs no exception unless another contract selected it. | numeric planning hints, optional ensemble selection, extra deep references, opportunistic parallelism |

Do not use `recommend`, `prefer`, `advisory`, or `guidance` to weaken a MUST. Those words are reserved for actual SHOULD/MAY behavior or for describing the host's **mechanical delivery mode** (for example, an instruction-only surface).

The repository-wide classification for #217 is:

| Obligation | Strength |
|---|---|
| Route before software/project execution | **MUST** |
| Resolve active required skill/reference bindings before their step | **MUST** |
| Follow an active skill binding's applicable core contract | **MUST** |
| Load unrelated keyword-matched documents or future-step bindings | Not required |
| Resolve selected-topology invariants/stages/checks/synthesis/verification | **MUST** |
| Choose tools, implementation technique, decomposition details, and local tactics | **MAY** within the MUST contract |
| Verify before claiming completion | **MUST** |
| Emit the unified Harness Status for non-trivial work | **MUST** |
| Discover relevant environment/host facts before relying on environment-sensitive behavior | **MUST** |
| Establish current target state before destructive overwrite/rewrite | **MUST** |
| Resolve Tier-3/team isolation before broad mutation: linked worktree or explicit degraded fallback | **MUST** |
| Use isolation for ordinary work when it materially reduces collision/risk | **SHOULD** |
| Honor team stage contracts, checks, synthesis barrier, and cold verifier when selected | **MUST** |
| Keep delegated agents inside declared scope and reconcile unexpected writes | **MUST** |
| Inspect the staged diff/commit scope before committing | **MUST**; split unrelated concerns **SHOULD** |
| Avoid huge/noisy reads/searches when a narrower query is sufficient | **SHOULD** |
| Numeric iteration/revision/replan/worker values | **MAY** guide planning; never hard-block |
| Select ensemble review | **MAY** when task shape warrants it; once selected, disagreement preservation and independent verification are **MUST** |
| Durable memory writes | **MUST** be authorized by the active workflow/session contract |

## Why This Is Not a Rigid Global Pipeline

Harness still rejects a universal `TODO → TDD → team → verification` sequence.

The router chooses the **smallest sufficient topology**:

- `solo-direct` for bounded one-pass work;
- `solo-iterate` for ordinary bounded reason/act work with objective verification;
- `team-staged` for dependent multi-stage work;
- `team-parallel` only for validated independent workstreams;
- `team-workspace` when persistent roles/handoffs/memory are materially needed.

Domain skills and references are conditional on the needs of each requirement step. The contract says “execute the selected lifecycle”, not “execute every skill in the repository.” Unknown required bindings remain visible and unresolved; they do not turn workflow hooks into a persistent lock.

## The 4 Pillars of AI Model Guidance

### 1. Environment Alignment — Discovery over Assumption

Relevant environment discovery is a conditional **MUST**: establish OS, shell, package/runtime context, repository boundaries, and host capabilities before relying on environment-sensitive behavior. On surfaces that package preflight/session hooks this may be injected automatically; instruction-only hosts MUST do it explicitly when needed.

### 2. Guardrails — Lifecycle Boundaries

Action gates, scope guards, and completion checks protect specific transitions. They **SHOULD** remain narrow and evidence-driven. Explicit user/host permission and safety boundaries can block supported operations; workflow and recovery guidance remains agent-directed. The former Rule-of-3 counter and forced-reflection path are retired under [#394](https://github.com/dyphn1/Harness-everything/issues/394).

### 3. Context Preservation — Progressive Disclosure

**SHOULD** load the smallest useful context. An active required skill's complete entry **MUST** be read and followed; optional bindings resolve as loaded or not-needed. Future-step bindings remain undisclosed until active. Machine-visible workflow state SHOULD carry lifecycle facts instead of repeating large prompt blocks.

### 4. Self-Evolution — Learn from Workflow Evidence

`experience-review` **MUST** ground durable learning in verified recovery/workflow evidence. Escape events, repeated replans, verifier fail→pass transitions, and recurrence outcomes **MAY** provide that evidence. Durable learning MUST improve future coverage rather than grant a shortcut around the current workflow, and remains distinct from runtime session state.

## Mechanism-First Cooperation

Harness prefers a compact control loop:

```text
route -> select workflow -> execute -> verify
                              | fail -> bounded re-plan
                              | uncovered -> evidence-backed escape
                              | pass -> complete
```

This leaves creativity where stronger models benefit from it while making lifecycle obligations observable and testable.

For skill-level coordination, see [Mechanism-First Skill Mesh](../skills/skill-mesh.md). For current installation/enforcement/evidence status, see [Platform Capability Matrix](../hosts/platform-capabilities.md).
