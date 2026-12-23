# Hooks and Safety: History

What was tried, why it changed and what was removed. For the current behavior, see [README.md](README.md).

## From locks to reminders

Harness once stopped work after repeated failures and required a written reflection. The locks needed their own recovery steps and sometimes trapped a session. They were mapped, removed, and the remaining text corrected. The last counter was retired when lessons began to arrive at the moment of action.

| Issue | Subject | Closed |
| --- | --- | --- |
| [#188](https://github.com/dyphn1/Harness-everything/issues/188) | docs: map enforcement and lock mechanisms with diagnostic flows | 2026-09-19 |
| [#190](https://github.com/dyphn1/Harness-everything/issues/190) | refactor(runtime): remove workflow hard locks and numeric budget enforcement | 2026-09-20 |
| [#206](https://github.com/dyphn1/Harness-everything/issues/206) | docs(architecture): docs/architecture.md:74 lists 'loop budgets' as an applicable mechanism after #190 removed numeric budget enforcement | 2026-09-20 |
| [#229](https://github.com/dyphn1/Harness-everything/issues/229) | docs(architecture): boundary-guard/depth-guard read as flagship hard-block examples; action-gate.js's surviving enforcement role isn't named | 2026-09-22 |
| [#394](https://github.com/dyphn1/Harness-everything/issues/394) | feat(hooks): inject matching error-ledger lessons into agent context at the point of action | 2026-11-21 |

## A narrower and stronger gate

The gate learned to cover tools outside the shell, to respect the permission mode of the host, and to leave routine actions alone. The reminders lost their false alarms.

| Issue | Subject | Closed |
| --- | --- | --- |
| [#90](https://github.com/dyphn1/Harness-everything/issues/90) | fix(hooks): atomic-commit-check nudges on edits outside the workspace and when nothing is uncommitted | 2026-09-17 |
| [#99](https://github.com/dyphn1/Harness-everything/issues/99) | fix(runtime): close Claude plugin fail-open and shared action-gate robustness gaps | 2026-09-15 |
| [#100](https://github.com/dyphn1/Harness-everything/issues/100) | fix(hooks): scope atomic-commit nudges and expand destructive-command classifier coverage | 2026-09-17 |
| [#107](https://github.com/dyphn1/Harness-everything/issues/107) | fix(action-gate): defer to Claude Code permission modes instead of forcing ask prompts | 2026-09-15 |
| [#135](https://github.com/dyphn1/Harness-everything/issues/135) | feat(action-gate): cover side-effecting MCP and non-shell local tools | 2026-09-18 |
| [#166](https://github.com/dyphn1/Harness-everything/issues/166) | fix(hooks): success paths require exitCode===0 and never run on Claude Code (handoff status, rule-of-3 reset) | 2026-09-18 |
| [#283](https://github.com/dyphn1/Harness-everything/issues/283) | test(action-gate): mechanism-2ad fails when the repo checkout lives under os.tmpdir() | 2026-10-07 |
| [#508](https://github.com/dyphn1/Harness-everything/issues/508) | fix(action-gate): defer routine Codex GitHub Issue mutations to host authorization | 2026-11-22 |
