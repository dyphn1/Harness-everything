---
id: DIST-004
status: accepted
---

# DIST-004 — Runtime state lives in one place outside the project

> Retrospective record of a decision that already shipped (2026-09-10). The owner accepted it on 2026-12-24.

## Decision

- Workspace and session state is stored under `~/.agents/harness-everything/`. `HARNESS_STATE_HOME` can move it.
- It is kept per workspace, by the real path of the workspace and not by the current directory.
- The predictor keeps its observations and models under the same folder by default, shared by all workspaces, with location settings of their own.
- Files that people should review and commit, such as decision records and project rules, stay in the repository.

## Why

Each script found its own root by walking up from the current directory. When an agent entered a test folder or a nested repository, a new state folder appeared there. Files were scattered, and the state of one session split into several partial records ([#42](https://github.com/dyphn1/Harness-everything/issues/42)).

## Rejected alternatives

- **Repair the fallback in each script.** The same function had been copied into nine files.
- **Keep state in each project and ignore it in Git.** It still scatters, and it still changes the user's repository.

## Consequences

- Removing a project does not remove its state.
- A path comparison must handle aliases and Windows short names, or one workspace gets two states.

## Evidence

- Implementation: [workspace.js](../../scripts/lib/workspace.js).
- Tests: [state-home-isolation-security.test.js](../../ci/state-home-isolation-security.test.js), [state-session-alias-portability.test.js](../../ci/state-session-alias-portability.test.js).
