---
name: review-resolve
description: "Work through review feedback already received: accept, reject with a reason, or clarify each comment, verify accepted fixes, and record the outcome. USE FOR: \"address the review comments on my PR\", \"respond to review feedback\". DO NOT USE FOR: \"review this PR\" (code-review), \"commit the fixes\" (git-commit)."
license: Apache-2.0
metadata:
  alias: receive-review
  author: Miya Daniel
  version: 1.21.2
---

# Receive Review Feedback

## Skill Contract

| Component | Specification |
| :--- | :--- |
| **Trigger / Input** | Review comments or feedback already received. |
| **Expected Output** | Per-comment dispositions and verification evidence for accepted fixes. |
| **State Mutations** | Applies accepted changes within the user's scope. |
| **Enforcement Gate** | Use `change-verify` to prove accepted fixes. |

## USE FOR:
- Dispositioning reviewer comments on work already reviewed
- Explaining which feedback is accepted, rejected, or needs clarification

## DO NOT USE FOR:
- Conducting an independent review (`code-review`)
- Committing changes without explicit authorization (`git-commit`)

For each comment, record accept, reject with a reason, or clarify. Apply accepted fixes and prove them through `change-verify`. Use `code-review` when asked to conduct an independent review. Hand an authorized commit to `git-commit`.

Deep dive: <this-skill-dir>/references/receiving-feedback.md
