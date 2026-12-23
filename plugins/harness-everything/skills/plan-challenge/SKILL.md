---
name: plan-challenge
description: Stress-test plans and architectures one question at a time, expose blind spots, update domain terminology, and suggest an explicit spec-write handoff when alignment is complete.
license: Apache-2.0
metadata:
  alias: grill-me
  author: Miya Daniel
  version: 1.21.5
---

# Plan Challenge

Stress-test a plan one question at a time.

## USE FOR:
- vague plans or architecture proposals
- adversarial design review
- unresolved decision branches

## DO NOT USE FOR:
- implementation or spec publication
- ticket decomposition
- casual Q&A

## Skill Contract

| Component | Specification |
| :--- | :--- |
| **Trigger / Input** | Plan evaluation or explicit "grill me". |
| **Expected Output** | Resolved decision tree plus explicit `/spec-write` handoff suggestion. |
| **State Mutations** | May update `CONTEXT.md`; does not auto-run publication/ticket skills. |
| **Enforcement Gate** | Ask ONE question at a time. Never auto-run `spec-write` or `ticket-split`. |

## Workflow

1. Read relevant code, context, and ADRs.
2. Challenge one branch at a time with project terminology.
3. Update glossary terms as they resolve.
4. On consensus, recommend explicit `/spec-write`.
5. Suggest the next execution route without auto-invoking explicit-only skills.

Deep dive: <this-skill-dir>/references/grilling-playbook.md
