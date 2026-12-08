# Workflow: Implement Plan

> Execute an already-approved plan in working end-to-end slices. Each slice is verified before the next one starts.

Source of truth: `implement-plan/SKILL.md`. The skill lives at `skills/workflow/implement-plan/`.

Plan execution is selected by the router from keyword signals (for example "implement this approved plan", "execute these approved tickets", "one working slice at a time"). It never forces a skill: the router offers `implement-plan` as a candidate step binding, and the agent resolves it when that step is active. Milestone tracking stays with `todo-driven-workflow`; turning a spec into tickets stays with `to-tickets`.

## 1. Skill Behavior Workflow

```mermaid
graph TD
  Plan[Approved plan or approved tickets] --> Path[Connect the smallest end-to-end path]
  Path --> Baseline[Record a baseline on that path]
  Baseline --> Slice[Implement one slice in dependency order]
  Slice --> Prove{Slice verified?}
  Prove -->|behavior change| Tdd[tdd for the behavior]
  Tdd --> Verify[verification-loop for proof]
  Prove -->|no behavior change| Verify
  Verify -->|next slice| Slice
  Slice -->|progress stalls| ZoomOut[zoom-out]
```

## 2. Routing and Escalation Path

```mermaid
graph TD
  Signal[Keyword signal: approved plan, approved tickets, one working slice] --> Candidate[implement-plan candidate binding]
  Candidate --> Plan[implement-plan SKILL]
  Track[Refactor tracked as todos] --> Todo[todo-driven-workflow]
  Spec[Approved spec to tickets] --> ToTickets[to-tickets]
  Plan -->|milestones| Todo
  Plan -->|staged multi-agent run| Fable[fable-mode]
```

## 3. Verification Check

- [ ] The smallest end-to-end path was connected and a baseline recorded before refinement
- [ ] Each slice started only after its dependencies were verified
- [ ] Behavior changes went through `tdd`; proof ran through `verification-loop` before advancing
- [ ] Stalled progress was handed to `zoom-out` instead of looping
- [ ] No counter, lock or forced skill loading was added; the binding stays an optional candidate
