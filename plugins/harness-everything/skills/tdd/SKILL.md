---
name: tdd
description: "Drive Standard Tasks (Tier 2) with Test-Driven Development (RED/GREEN/REFACTOR) backed by terminal test evidence. USE FOR: \"implement a feature test-first\", \"fix a bug with a regression test\", \"refactor safely under tests\". DO NOT USE FOR: \"macro planning or scaffolding\", \"docs-only work with no testable logic\"."
license: Apache-2.0
metadata:
  author: Miya Daniel
  version: 1.8.0
---

# Test-Driven Development

**ROUTER:** Select unit or integration evidence before RED/GREEN/REFACTOR.

## Skill Contract

| Component | Specification |
| :--- | :--- |
| **Trigger / Input** | Tier 2 feature, bugfix, or behavior-preserving refactor. |
| **Expected Output** | RED/GREEN logs and a profile-tagged quality report. |
| **State Mutations** | Tests, implementation, TODO state, and optional report JSON. |
| **Verification** | Derive required evidence from task acceptance and applicable workflow obligations. When scored evidence is required, every applicable condition must pass the quality gate; a failure means acceptance is unmet. This is a semantic acceptance requirement, not an automatically invoked completion hook. |

## USE FOR:
- implementing behavior test-first
- bug regression tests
- safe refactors under tests

## DO NOT USE FOR:
- macro planning or scaffolding
- docs-only or non-testable work

## Route the Behavior

Load `<this-skill-dir>/references/core-discipline.md` and `<this-skill-dir>/references/quality-model.md`, then only the unit or integration guide needed. Keep their applicability rules separate. Start evidence from `<this-skill-dir>/fixtures/pass-evidence.json`; schemas are `<this-skill-dir>/schemas/quality-evidence.schema.json` and `<this-skill-dir>/schemas/quality-report.schema.json`.

When scored evidence is required, run `node "<this-skill-dir>/scripts/quality-gate.js" <evidence.json>`. From the Harness repository checkout, `npm run tdd:quality -- <evidence.json>` is an equivalent convenience alias; installed projects use the skill path above.

Deep dive: <this-skill-dir>/references/core-discipline.md

When a GREEN attempt reveals a wrong assumption, an unclear impact boundary, or no useful next check, the agent may invoke `zoom-out` to reassess. Continue when each iteration adds evidence and justifies the next step; no failure count requires a pause.
