# OpenCode (V2 only)

To install the plugin, follow [its README](../../opencode-plugin/README.md).

## Reads from this repo
- `AGENTS.md` natively (searched upward; nested ones load on file read); `CLAUDE.md` only as a fallback.
- `.opencode/agents/*.md` (generated roles, `mode: subagent`), `.opencode/commands/`, `.opencode/plugins/*.{js,ts}`, project `opencode.json(c)`. No path-scoped rules.

## Known issues
| Date | Issue | Evidence |
|---|---|---|
| 2026-12-19 | Live: `opencode debug agents --standalone` in a clone lists the four `harness-*` agents as `mode: subagent`. | executed |
| 2026-12-19 | Local user config uses singular `permission` / `plugin` keys where the docs show plural; which one 2.4.1 honours is not live-tested. | inconclusive |
| 2026-12-19 | Skills are read from `.opencode/skills`, `.claude/skills` and `.agents/skills`, not the repo's `skills/`; repo skill dirs stay out (owner 2026-12-19). | source-traced (docs) |

## Evidence boundary

- **Support boundary (V2-only, #453):** Harness supports the OpenCode V2 plugin API only; OpenCode 1.x / V1 is unsupported.
- New features, fixes, tests, and host compatibility work target V2 only. No V1 public entrypoint, V1-only event fallback, V1 hook registration, or compatibility mode may be added.
- Retain historical V1 artifacts, but never promote them to current V2 capability evidence.
- Reintroducing V1 support requires an explicit owner-approved support-contract change; it is not a routine compatibility fix.
- State the V2 API family as the supported boundary. Tested V2 versions are recorded separately (`2.1.3` server-log load-only; `2.1.4` limited session workspace trace; one isolated `2.1.4` macOS 26.6.2 [V2 lifecycle trace](../../benchmarks/results/live-host/opencode-2026-11-24-v2-lifecycle/README.md) establishing V2 default-export load, V2 tool hooks, V2 event envelope + `session.execution.succeeded`, and completion → verification → reminder delivery on a long-lived server — standalone `opencode run` exits before verification finishes; and two isolated `2.4.1` macOS 26.7.3 long-lived server runs: [turn → export trace](../../benchmarks/results/live-host/opencode-2026-11-28-397-turn-export/README.md) establishing observation recording + idempotent training export, with router/context injection indirectly observed (model emitted the injected label contract) rather than a full injection trace, and [steering trace](../../benchmarks/results/live-host/opencode-2026-11-28-450-steering-trace/README.md) establishing mid-turn live steering delivery shape as witness-only for #450; ledger lessons, session create/delete reset, cancellation, global scope, npm install, and other versions/OSes remain unverified); none establishes a validated minimum patch version or coverage of every V2 release.

The V2 plugin also registers `harness_workflow` for plan/start and workflow
evidence updates. Add `{"action":"harness_workflow","resource":"*","effect":"allow"}`
after any matching broad deny. Keep `external_directory` denied and the shell
allow list intact. On OpenCode 2.6.7 (macOS, 2026-12-29) a headless run with the
entry took the workflow to `running`; without it the tool was not offered and
the plan stayed `pending` ([trace](../../benchmarks/results/live-host/opencode-2026-12-29-827-workflow-tool/README.md)).
Windows and Linux have not been tried.

**Historical / unsupported V1 evidence:** the retained [OpenCode evidence](../../benchmarks/results/live-host/opencode-2026-09-16/README.md) documents project-scope `.js` loading and edit/verification state on OpenCode 1.18.31 (macOS). It is preserved as historical/unsupported evidence only and does not establish current V2 capability:

- The final snapshot is post-reset (`hardLock: false`, `count: 1`).
- Hard lock is only an interactive observation with no retained blocked-tool trace.
- Historical reflection was operator-seeded, then agent-rewritten; agent-controlled state deletion reset the breaker. Rule-of-3 enforcement has since been retired.
- Global scope, npm-package installation, and other OpenCode versions remain unverified.
