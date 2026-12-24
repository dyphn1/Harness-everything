---
id: DIST-008
status: accepted
---

# DIST-008 — V1 and V2 share one set of commands

> The owner decided this on 2026-12-24.

## Decision

- `harness <command>` is the one public entry point. V1 and V2 use the same command names with the same meaning.
- V2 may improve or rebuild what happens inside a command. The definition a user sees does not change: its name, its documented arguments, what it does and what its exit code means.
- A command may gain a new form if every existing form keeps working.
- `bin/cli.js` is that entry point. The script under `v2/bin/` is internal.

| Command | Purpose |
| --- | --- |
| `install`, `uninstall`, `add` (also `skill`, `skills`) | Put Harness or single skills in place, or remove them |
| `plugin-sync`, `codex-hooks`, `verify-install` | Update the native plugin, manage the Codex hook fallback, check an installation |
| `doctor` | Report problems on this machine without changing anything |
| `next` | Recommend a route for a prompt |
| `sense` | Print the environment and the lessons that apply here |
| `board` | Manage the work board and its cards |
| `verify` | Without arguments, run the project gate; with `-- <command>` or `--item <id>`, run that check and record the result |
| `exp` | Review stored lessons |
| `self-regression` (also `test`), `version` | Check this package, print its version |

## Why

V1 and V2 had separate entry points, and `verify` meant something different in each. People, hooks and agent instructions call these commands by name. If V2 brought its own set, every rebuild would break them, and moving from V1 to V2 would mean learning the tool again.

## Rejected alternatives

- **Give V2 its own commands.** Two tools would do the same work under different names.
- **Rename `plugin-sync` to `sync`.** Published instructions already use `plugin-sync`, and the shorter name does not say what is synchronized.
- **Replace the bare `verify`.** Hosts without a stop hook are told to run it before a task is declared complete.

## Limits

- The text a command prints for people may change. Only its JSON output and exit code are meant for programs.
- The internal files stay in `v2/` for now, although V1 uses them.

## Evidence

- Entry point: [cli.js](../../bin/cli.js).
- Test: [repo-cli-surface-behavior.test.js](../../ci/repo-cli-surface-behavior.test.js).
