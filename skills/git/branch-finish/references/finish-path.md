# Finish Path

Open this guide when preparing a branch for handoff or reporting pull-request readiness.

## Readiness record

Capture the current branch, working-tree status, base relationship, and the checks already run. Mark missing or stale evidence as unchecked. If synchronization or generated-file refresh changes the tree, run the relevant checks again against that final tree.

## Publication boundary

Report branch readiness independently from publication. When the existing action gate has not authorized publication, record `publication blocked / not authorized` and make no publication call. When the host completes an authorized publication, retain the pull-request link and the final verification evidence together.

## Handoff sequence

1. Inspect the branch and working tree.
2. Gather verification evidence and identify stale checks.
3. Apply only authorized branch synchronization and repository-required generated-file refreshes.
4. Re-run affected checks on the resulting tree.
5. Report readiness; include pull-request evidence only when the existing authorization path completed publication.
