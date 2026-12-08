# Workflow: Finish a Branch

> Prepare the working branch for handoff and report readiness with current verification evidence.

```mermaid
flowchart TD
  Inspect[Inspect branch, base, status, and existing checks] --> Fresh{Evidence current for this tree?}
  Fresh -->|no| Sync[Apply authorized synchronization or generated-file refresh]
  Sync --> Verify[Run affected checks on the resulting tree]
  Fresh -->|yes| Ready[Record readiness and remaining unchecked evidence]
  Verify --> Ready
  Ready --> Gate{Existing action gate satisfied?}
  Gate -->|no| Blocked[Record publication blocked / not authorized]
  Gate -->|yes| Publish[Use the authorized host publication path]
  Publish --> PR[Record pull-request evidence]
```

## 1. Read the current state

Record the working branch, its base, the working-tree status, and the checks that have evidence for the current tree. A check from before a later edit or synchronization does not prove the resulting tree.

## 2. Refresh and verify

Apply branch synchronization and generated-file refresh only under the repository rules and existing authorization. Run affected checks again after any tree change. Report unavailable checks as unchecked with the reason.

## 3. Respect publication authorization

Keep readiness separate from publication. If the existing action gate is not satisfied, report `publication blocked / not authorized` and make zero publication calls. When the host completes an authorized publication, record its pull-request link with the final verification evidence. The optional `finish-branch` candidate does not grant permission to commit, synchronize, publish, or merge.
