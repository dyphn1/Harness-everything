# Workflow: Team Stage Check

> Background guard for compact context, bounded stage scope, explicit handoffs, authorized commit boundaries, and build-divergence signals.

Source of truth: `team-stage-check/SKILL.md`.

## 1. Workflow

```mermaid
graph TD
  Active[fable-mode active] --> Compact[Compact milestone state]
  Compact --> Handoff[Verify handoff manifest]
  Handoff --> Diverge{Build errors diverging?}
  Diverge -->|no| Continue[Continue guarded work]
  Diverge -->|yes| Warn[Surface regression and evidence]
  Warn --> Choose{Would reassessment help?}
  Choose -->|yes| Reassess[Agent-initiated approach-reassess]
  Choose -->|not yet| Continue
  Reassess --> Continue
```

Commit boundaries are guidance only. Create commits only when the user or active host/workflow has authorized them; otherwise leave changes uncommitted.

## 2. Verification

- [ ] Milestone state compacted and irrelevant broad reads avoided.
- [ ] Handoff manifest written and verified.
- [ ] Divergence surfaced without creating an independent hard stop.
- [ ] Reassessment remains agent-initiated; productive work can continue when checks add evidence.
- [ ] Commits occur only with user/host authorization.
- [ ] Detail follows `team-stage-check/references/discipline-rules.md`.
