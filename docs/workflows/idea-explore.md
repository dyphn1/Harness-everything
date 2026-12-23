# Workflow: Idea Explore

> Explore an open idea, compare viable options against the user's constraints, and preserve the user's choice.

Source of truth: `idea-explore/SKILL.md`. The skill lives at `skills/development/idea-explore/`.

The router may offer `idea-explore` as an optional candidate when a user is brainstorming or exploring alternatives before choosing. It does not force the skill to load. Start from an open idea, compare options against constraints, then carry the agreed direction into `spec-write` or record that the discussion ended without a decision. Send a request to challenge an existing plan to `plan-challenge`; execution of an approved plan belongs to `plan-implement`.

## 1. Decision flow

```mermaid
flowchart TD
  Idea[Open idea] --> Options[Explore viable alternatives]
  Options --> Constraints[Compare against goals and constraints]
  Constraints --> Choice{Direction agreed?}
  Choice -->|yes| Spec[spec-write]
  Choice -->|no| Closed[Record discussion ended without a decision]
  Existing[Existing plan to challenge] --> Grill[plan-challenge]
```

## 2. Routing checks

- [ ] Both brainstorming and pre-decision alternative prompts can surface `idea-explore` as a candidate.
- [ ] A plan challenge stays with `plan-challenge`.
- [ ] An approved plan stays with `plan-implement`.
- [ ] An agreed design stays with `spec-write`.
- [ ] Candidate presence does not force skill loading or change workflow and permission behavior.
