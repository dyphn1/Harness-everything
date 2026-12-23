# Workflow: Plan Implement

> Execute an already-approved plan in working end-to-end slices. Each slice is verified before the next one starts.

Source of truth: `plan-implement/SKILL.md`. The skill lives at `skills/workflow/plan-implement/`.

Plan execution is selected by the router from keyword signals (for example "implement this approved plan", "execute these approved tickets", "one working slice at a time"). It never forces a skill: the router offers `plan-implement` as a candidate step binding, and the agent resolves it when that step is active. Milestone tracking stays with `todo-track`; turning a spec into tickets stays with `ticket-split`.

## 1. Skill Behavior Workflow

```mermaid
graph TD
  Plan[Approved plan or approved tickets] --> Path[Connect the smallest end-to-end path]
  Path --> Baseline[Record a baseline on that path]
  Baseline --> Slice[Implement one slice in dependency order]
  Slice --> Prove{Slice verified?}
  Prove -->|behavior change| Tdd[tdd for the behavior]
  Tdd --> Verify[change-verify for proof]
  Prove -->|no behavior change| Verify
  Verify -->|next slice| Slice
  Slice -->|progress stalls| ZoomOut[approach-reassess]
```

## 2. Routing and Escalation Path

```mermaid
graph TD
  Signal[Keyword signal: approved plan, approved tickets, one working slice] --> Candidate[plan-implement candidate binding]
  Candidate --> Plan[plan-implement SKILL]
  Track[Refactor tracked as todos] --> Todo[todo-track]
  Spec[Approved spec to tickets] --> ToTickets[ticket-split]
  Plan -->|milestones| Todo
  Plan -->|staged multi-agent run| Fable[fable-mode]
```

## 3. Verification Check

- [ ] The smallest end-to-end path was connected and a baseline recorded before refinement
- [ ] Each slice started only after its dependencies were verified
- [ ] Behavior changes went through `tdd`; proof ran through `change-verify` before advancing
- [ ] Stalled progress was handed to `approach-reassess` instead of looping
- [ ] No counter, lock or forced skill loading was added; the binding stays an optional candidate
