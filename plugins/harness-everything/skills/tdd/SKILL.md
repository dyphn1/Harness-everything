---
name: tdd
description: "Drive Standard Tasks (Tier 2) with Test-Driven Development (RED/GREEN/REFACTOR) backed by terminal test evidence. USE FOR: \"implement a feature test-first\", \"fix a bug with a regression test\", \"refactor safely under tests\". DO NOT USE FOR: \"macro planning or scaffolding\", \"docs-only work with no testable logic\"."
license: Apache-2.0
metadata:
  author: Miya Daniel
  version: 1.15.1
---

# Test-Driven Development

**ROUTER:** Select unit or integration evidence before RED/GREEN/REFACTOR.

## Skill Contract

| Component | Specification |
| :--- | :--- |
| **Trigger / Input** | Tier 2 feature, bugfix, or behavior-preserving refactor. |
| **Expected Output** | RED/GREEN evidence; a scored report when explicitly required. |
| **State Mutations** | Tests, implementation, TODO state, and optional report JSON. |
| **Verification** | Acceptance is a semantic acceptance requirement, not an automatically invoked completion hook. If scoring is not required, record “Full scored report — N/A because …” in existing acceptance/evidence text; bindings/checks remain. |

## USE FOR:
- behavior changes and regression fixes

## DO NOT USE FOR:
- macro planning or docs-only work without testable behavior

## Route the Behavior

Evidence before RED: a focused flip must show the whole simple condition; prove mechanically decidable criteria in full. Report N/A waives neither acceptance nor bindings.

Load `<this-skill-dir>/references/core-discipline.md` and `<this-skill-dir>/references/quality-model.md`, then only the needed unit/integration guide. Keep their applicability rules separate.

Gate: `node "<this-skill-dir>/scripts/quality-gate.js" <evidence.json>` (evidence template and schemas: quality model). In the Harness checkout, `npm run tdd:quality` is an alias.

Deep dive: <this-skill-dir>/references/core-discipline.md

When a GREEN attempt reveals a wrong assumption, an unclear impact boundary, or no useful next check, the agent may invoke `zoom-out` to reassess. Continue when each iteration adds evidence and justifies the next step; no failure count requires a pause.
