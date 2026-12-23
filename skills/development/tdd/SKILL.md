---
name: tdd
description: "Drive behavior changes and behavior-preserving refactors with Test-Driven Development (RED/GREEN/REFACTOR) backed by terminal test evidence. USE FOR: \"implement a feature test-first\", \"fix a bug with a regression test\", \"refactor safely under tests\". DO NOT USE FOR: \"macro planning or scaffolding\", \"docs-only work with no testable logic\"."
license: Apache-2.0
metadata:
  author: Miya Daniel
  version: 1.16.0
---

# Test-Driven Development

**ROUTER:** Select unit or integration evidence before RED/GREEN/REFACTOR.

## Skill Contract

| Component | Specification |
| :--- | :--- |
| **Trigger / Input** | Behavior-change step (ordinary or Fable) or behavior-preserving refactor. |
| **Expected Output** | RED/GREEN or baseline/post-refactor evidence; scored report when required. |
| **State Mutations** | Tests, implementation, TODO state, and optional report JSON. |
| **Verification** | A semantic acceptance requirement, not an automatically invoked completion hook. If scoring is not required, record “Full scored report — N/A because …” in existing acceptance/evidence text; bindings/checks remain. |

## USE FOR:
- behavior changes and regression fixes

## DO NOT USE FOR:
- macro planning or docs-only work without testable behavior

## Route the Behavior

Evidence before RED and N/A detail: see core-discipline.md / quality-model.md below.

Load `<this-skill-dir>/references/core-discipline.md` and `<this-skill-dir>/references/quality-model.md`, then only the needed unit/integration guide. Keep their applicability rules separate.

Scored-report gate (when required): `node "<this-skill-dir>/scripts/quality-gate.js" <evidence.json>` (schemas: quality model; `npm run tdd:quality` in checkout). Skip JSON/gate if report is N/A.

Deep dive: <this-skill-dir>/references/core-discipline.md

When a GREEN attempt reveals a wrong assumption, an unclear impact boundary, or no useful next check, the agent may invoke `approach-reassess` to reassess. Continue when each iteration adds evidence and justifies the next step; no failure count requires a pause.
