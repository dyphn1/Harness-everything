---
name: branch-finish
description: "Prepare a working branch for handoff by checking status, branch base, verification, synchronization, and pull-request evidence under existing authorization. USE FOR: “finish my branch and open the PR”. DO NOT USE FOR: “commit the staged fixes” (git-commit) or “review this PR” (code-review)."
license: Apache-2.0
metadata:
  alias: finish-branch
  author: Miya Daniel
  version: 1.36.5
---

# Finish a Branch

## 📋 Skill Contract

| Component | Specification |
| :--- | :--- |
| **Trigger / Input** | A request to prepare the current branch for handoff or report pull-request readiness. |
| **Expected Output** | Readiness summary with branch, verification, and pull-request evidence. |
| **State Mutations** | Authorized branch synchronization and generated-file refresh; commits and publication follow existing authorization. |
| **Enforcement Gate** | Run the project's documented full verification gate on the final tree. |

## USE FOR:
- Preparing a working branch for handoff
- Checking whether a branch is ready for a pull request

## DO NOT USE FOR:
- Committing without explicit intent (`git-commit`)
- Conducting an independent review (`code-review`)

## Handoff

Inspect status, branch/base, and test evidence. Use `worktree-isolate` for isolation and `git-commit` for an authorized commit. Use the base named by the pull request or repository configuration, and the project's own generators and verification commands. Use `change-verify` on the final tree. Record readiness and pull-request evidence. Existing authorization governs branch synchronization, push, pull-request creation, and any merge.

Deep dive: <this-skill-dir>/references/finish-path.md
