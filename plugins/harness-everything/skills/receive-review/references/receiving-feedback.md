# Receiving Review Feedback

Use this guide when a user asks to address feedback from an existing reviewer.

## Disposition each comment

Create one entry for every comment and mark it:

| Disposition | Record |
|---|---|
| Accept | The change made and its verification evidence. |
| Reject | Why the requested change conflicts with the contract or evidence. |
| Clarify | The unresolved question and the decision needed to proceed. |

Do not treat reviewer feedback as authorization to change unrelated files, publish, merge, or commit. Ask for clarification only when the requested outcome cannot be inferred from the comment and the existing scope.

## Verify accepted changes

Run the relevant focused checks, then use `verification-loop` for the requested delivery evidence. Report checks that could not run as unchecked. Hand a commit to `git-commit` only when the user explicitly authorized it.

Use `code-review` when the user asks for a fresh independent review instead of dispositioning feedback already received.
