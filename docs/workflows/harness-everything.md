# Workflow: Harness Everything

> Route software/project work through the Harness kernel: classify Tier 1/2/3, establish mandatory invariants, compose step-scoped knowledge bindings, then let the agent choose tactics. Not general Q&A or non-software writing.

Source of truth: `harness-everything/SKILL.md`. Deep dive: `harness-everything/references/triage-and-tiers.md`.

For editorial checks on governed documents, use the owning [to-spec doc-check reference](../../skills/documentation/to-spec/references/doc-check.md) and its `skills/documentation/to-spec/scripts/doc-check.js` command. The check requires the `to-spec` skill; Core's triage guide points to that peer.

---

## 1. Skill Behavior Workflow

The kernel establishes the smallest sufficient workflow before mutation. Normalized keyword signals help compose ordered requirements but never select document paths. Each step declares its required/optional knowledge; the selected topology is mandatory to resolve.

```mermaid
graph TD
  Start([User Prompt Received]) --> CheckSoftware{Software / Engineering Task?}
  CheckSoftware -->|No: Pure Chat / Translation / Web Search| BypassHarness["Bypass Harness Completely - Reply Directly"]
  CheckSoftware -->|Yes: Code / Architecture / Project| ExecuteRouter["Run kernel-router.js OR reuse UserPromptSubmit hook output"]
  ExecuteRouter --> TriageTier{Triage Tier}
  TriageTier -->|Tier 1: Trivial| Tier1Route["direct-single: smallest sufficient tactic"]
  TriageTier -->|Tier 2: Standard| Tier2Route["iterative-single: verify each increment"]
  TriageTier -->|Tier 3: Macro| Tier3Route["fable-staged / fable-parallel / fable-multi-agent-workspace"]
  Tier1Route --> Checkpoint["Surface Harness Routing Checkpoint"]
  Tier2Route --> Checkpoint
  Tier3Route --> Checkpoint
  Checkpoint --> Decompose["Compose ordered requirement steps and bindings"]
  Decompose --> Execute["Load/resolve only active-step bindings; execute selected topology"]
  Execute --> VerifyGate{Objective evidence supports completion?}
  VerifyGate -->|Yes| Done([Evidence-backed completion])
  VerifyGate -->|No| Diagnose["Diagnose / bounded re-plan"]
  Diagnose --> Choice{What does the evidence support?}
  Choice -->|Reassess now| ZoomOut["zoom-out: rebuild facts read-only and revise the next check"]
  Choice -->|Productive iteration| Execute["Continue while attempts yield evidence or narrow the cause"]
  ZoomOut --> Execute
```

---

## 2. Triggering and Routing Path

This diagram shows how the `harness-everything` skill is triggered and how it composes step-scoped knowledge bindings. Keyword signals are not document selectors; the selected topology is not advisory.

```mermaid
graph LR
  UserPrompt([User Input]) --> Router["harness-everything / kernel-router.js + tier-router.js"]

  Router -->|Behavior change| Ch1["Bind TDD to the behavior-change step"]
  Router -->|Verification| Ch2["Bind verification-loop to the verification step"]
  Router -->|Large / Multi-source / Multi-session| Ch3["Fable stages expose bindings only when dependencies pass"]
  Router -->|Architecture / Plan review| Ch4["Bind domain skills/references only to their consuming step"]

  Ch1 --> Invariants["Invariants: route-before-execution, verify-before-claim, loop-awareness, resolve-active-required-bindings, resolve-selected-workflow"]
  Ch2 --> Invariants
  Ch3 --> Invariants
  Ch4 --> Invariants

  style Router fill:#d35400,stroke:#e67e22,stroke-width:2px,color:#ffffff
  style Invariants fill:#1abc9c,stroke:#16a085,stroke-width:2px,color:#ffffff
```

---

## 3. Real-World Use Case Flowchart

```mermaid
graph TD
  Input1["User: 'Add a new settings page'"] --> Router1["kernel-router.js executes"]
  Router1 --> Triage2["Triaged as Tier 2: Standard Task"]
  Triage2 --> Checkpoint1["Planning signals help decompose ordered requirements"]
  Checkpoint1 --> Eval1["Bind TDD to behavior change; verification-loop to verification"]
  Eval1 --> Exec1["Load current-step binding, execute, and verify before claiming done"]
  Exec1 --> Done1([Feature delivered with objective evidence])

  Input2["User: 'Refactor DB architecture across services'"] --> Router2["kernel-router.js executes"]
  Router2 --> Triage3["Triaged as Tier 3: Macro Task"]
  Triage3 --> Iso["Verify linked Git worktree isolation before source mutation"]
  Iso --> Exec2["fable-mode stage map + per-stage checks + cold verification"]
  Exec2 --> Done2([Staged delivery with per-stage evidence])

  Input3["User: 'Just fix this typo'"] --> Router3["kernel-router.js executes"]
  Router3 --> Triage1["Triaged as Tier 1: Trivial Task"]
  Triage1 --> Exec3["direct-single: smallest sufficient edit, then verify"]
  Exec3 --> Done3([Typo fixed, no ceremony added])
```

Escape applies only to genuinely uncovered workflow scope with explicit scope + evidence; covered obligations, isolation, and independent verification survive escape. Model confidence alone never justifies skipping the selected topology.

---

## 4. Verification Check

To ensure that the `harness-everything` skill is operating in strict compliance with Harness OS design laws, verify the following:

- [ ] **Route before execution**: scope/tier and smallest applicable workflow established before mutation.
- [ ] **Bind knowledge by step**: required/optional skills and references are declared per ordered requirement; only active paths are loaded/disclosed.
- [ ] **Resolve selected workflow**: the selected topology executed to resolution; escape only for uncovered scope with evidence.
- [ ] **Verify before claim**: objective evidence (tests, checks, quoted tool output) supports completion.
- [ ] **Loop awareness**: an agent may use `zoom-out` at the first meaningful signal, while productive iterations may continue at any attempt.
