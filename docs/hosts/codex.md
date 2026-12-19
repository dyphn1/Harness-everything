# Codex CLI

## Reads from this repo
- `AGENTS.md` natively (git root down to cwd, closest wins, 32 KiB cap); no `@import`.
- `.codex/agents/*.toml` (generated roles: `name`, `description`, `developer_instructions`), `.codex/config.toml`, `.codex/rules/`, `.codex/hooks.json` — **only after the machine trusts the project**.

## Known issues
| Date | Issue | Evidence |
|---|---|---|
| 2026-12-19 | An untrusted clone prints `Untrusted project-local configuration is disabled` and skips all of `.codex/`; `codex exec --trust` enables it. One-shot workers run in untrusted throwaway clones, so they get `AGENTS.md` and their packet, not `.codex/agents`. | executed (Luna, pr702-review r2) |
| 2026-12-19 | In a trusted path (a linked worktree under the trusted repo directory counts), `codex exec` lists the four `harness-*` agents from `.codex/agents`; the trusted main checkout without them answers NONE. | executed (coordinator probe, 17e22984) |
| 2026-12-19 | Inside `codex exec -s workspace-write`, a nested `codex exec` fails: `failed to initialize in-process app-server client: Operation not permitted`. A Codex agent cannot self-test subagents from its sandbox. | executed |
| 2026-12-19 | The sandbox has no network: `npm ci` cannot run, so the coordinator installs `node_modules` in the clone before dispatch (round 1 of pr702-review could not run the mechanism test). | executed |
| 2026-12-19 | Hooks need per-machine `/hooks` approval (hash-based, re-approve after edits); repo hooks cannot roll out by clone alone. | source-traced (docs) |
| 2026-12-19 | Review depth: Luna (gpt-6-luna, high) returned 1 finding, then 0, where Helium found 9 (3 reproduced as executed). Do not use a single Luna review as the only gate for docs/generator changes. | executed (cross-check) |
