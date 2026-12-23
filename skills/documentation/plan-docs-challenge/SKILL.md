---
name: plan-docs-challenge
description: Challenge the plan against the existing domain model, sharpen terminology, and update CONTEXT.md and ADRs inline as decisions crystallise; use when stress-testing a plan against documented language and decisions.
license: Apache-2.0
metadata:
  alias: grill-with-docs
  author: Miya Daniel
  version: 1.21.6
---

# Plan Docs Challenge (Domain Modeling & Architectural Alignment)

Interview the design tree one question at a time with recommended answers; explore the codebase instead of asking.

## 📋 Skill Contract

| Component | Specification |
| :--- | :--- |
| **Trigger / Input** | Stress-testing a plan against domain language and documented decisions. |
| **Expected Output** | Structured interview; inline `CONTEXT.md` updates; ADR handoff. |
| **State Mutations** | Writes the context glossary and ADRs at resolved locations. |
| **Enforcement Gate** | Pure glossary; ADRs meet the 3-part bar; suggest explicit `/spec-write` after alignment. Never auto-run `spec-write` or `ticket-split`. |

## Workflow

1. Resolve storage with `<skills-repo-root>/agent-workspace-scaffold/scripts/project-docs-resolver.js`; root `<workspace>/CONTEXT-MAP.md` wins.
2. Challenge glossary conflicts; sharpen fuzzy terms to canonical ones.
3. Stress-test relationships with concrete scenarios; cross-check claims against code.
4. Update the context glossary inline, never batch; zero implementation details.
5. Offer an ADR only if hard to reverse + surprising without context + a real trade-off.
6. Hand off unverified design to `plan-challenge`; for aligned design suggest explicit `/spec-write`; for execution suggest `/ticket-split`, `team-run`, or `tdd` as appropriate without auto-invoking explicit-only skills.

Deep dive: <this-skill-dir>/references/session-playbook.md

## USE FOR:
- stress-testing plans against the domain model
- resolving fuzzy domain terminology
- capturing decisions into CONTEXT.md/ADRs inline

## DO NOT USE FOR:
- verifying unstable designs (`plan-challenge`)
- spec publishing without a grilling pass
