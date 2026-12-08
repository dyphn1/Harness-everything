# Workflow: Ideate

> Explore an open idea, compare viable options against the user's constraints, and preserve the user's choice.

Source of truth: `ideate/SKILL.md`. The skill lives at `skills/development/ideate/`.

The router may offer `ideate` as an optional candidate when a user is brainstorming or exploring alternatives before choosing. It does not force the skill to load. Start from an open idea, compare options against constraints, then carry the agreed direction into `to-spec` or record that the discussion ended without a decision. Send a request to challenge an existing plan to `grill-me`; execution of an approved plan belongs to `implement-plan`.

## 1. Decision flow

```mermaid
flowchart TD
  Idea[Open idea] --> Options[Explore viable alternatives]
  Options --> Constraints[Compare against goals and constraints]
  Constraints --> Choice{Direction agreed?}
  Choice -->|yes| Spec[to-spec]
  Choice -->|no| Closed[Record discussion ended without a decision]
  Existing[Existing plan to challenge] --> Grill[grill-me]
```

## 2. Routing checks

- [ ] Both brainstorming and pre-decision alternative prompts can surface `ideate` as a candidate.
- [ ] A plan challenge stays with `grill-me`.
- [ ] An approved plan stays with `implement-plan`.
- [ ] An agreed design stays with `to-spec`.
- [ ] Candidate presence does not force skill loading or change workflow and permission behavior.
