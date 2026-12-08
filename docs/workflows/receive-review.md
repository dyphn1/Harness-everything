# Workflow: Receive Review Feedback

> Disposition feedback already received, verify accepted fixes, and record the outcome.

The router may offer `receive-review` as an optional candidate when the user asks to address comments from an existing review. The candidate does not force the skill to load or authorize commits, publishing, or merging.

## 1. Feedback loop

```mermaid
flowchart TD
  Feedback[Existing review comments] --> Disposition{Disposition each comment}
  Disposition -->|accept| Apply[Apply in-scope fix]
  Disposition -->|reject| Reason[Record reason]
  Disposition -->|unclear| Clarify[Ask for clarification]
  Apply --> Verify[Verify accepted fixes]
  Verify --> Record[Record evidence and remaining comments]
  Reason --> Record
  Clarify --> Record
  Record --> Commit{Explicit commit authorization?}
  Commit -->|yes| GitCommit[Hand off to git-commit]
  Commit -->|no| Done[Report disposition]
```

## 2. Routing boundaries

- Feedback already received routes to `receive-review`.
- A request to conduct an independent review routes to `code-review`.
- An explicit commit request can add `git-commit`; mentioning a PR alone does not.
- Accepted changes are verified through `verification-loop`; unresolved requests remain visible.

## 3. Completion check

- [ ] Every comment has an accept, reject-with-reason, or clarify disposition.
- [ ] Accepted changes have focused verification evidence or are marked unchecked.
- [ ] No commit, merge, or publication occurs without the existing authorization and action-gate policy.
