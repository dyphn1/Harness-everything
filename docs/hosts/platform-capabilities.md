# Platform Capability Matrix

This is the repository-wide source of truth for current platform integration, installation, and enforcement claims. The machine-readable matrix is [platform-compatibility.json](platform-compatibility.json); this page explains its evidence boundaries and the most important operator-facing paths.

## Evidence policy

The matrix separates standalone Agent Skills from plugin support, bundled skills, lifecycle hooks, project/global scope, install/uninstall symmetry, assets/references, update/sync, and live-host verification. A package or deterministic mechanism test cannot be promoted to `Live verified` without a preserved real-host session, import report, or portal artifact.

The bundled `harness-everything` entry skill includes a profile-driven dispatch CLI for Codex, AGY, and OpenCode, packet linting, and its report writer. An installed-skill fixture exercises explain, lint, and dispatch/report behavior without a Harness checkout on the dependency path; this is package/mechanism evidence only and does not establish live-host behavior. See [agent dispatch CLI](../../skills/workflow/harness-everything/references/agent-dispatch.md).

Statuses are intentionally explicit:

- `Supported`: official/native host support and a verified Harness path.
- `Mechanism verified`: the repository package, adapter, or installer contract passes; a real host run is not confirmed.
- `Live verified`: preserved evidence shows a real host session or portal operation.
- `Partial`: only part of the capability is available or verified.
- `Unsupported`: official host documentation explicitly rules out the capability.
- `Unknown`: the capability or its current host behavior was not established.

Codex, Antigravity (AGY), and OpenCode are `Partial` in `liveHostVerification`. The Codex artifact verifies user-hook compatibility capture for two consecutive turns on one Windows Codex CLI host; native plugin-hook mounting and other host/version combinations remain unverified. The AGY artifacts cover global Desktop App `2.34.0` (macOS: `GetAllPlugins` load, `SessionStart`, `PreInvocation` dedup, `PreToolUse` `write_file`/`run_command`, `PostToolUse` edit tracking, and `Stop` block/allow), `agy` CLI `1.5.15` (macOS: `validate`/`list --json`, temporary `probe-hooks` 5-hook fire, `write_file` dispatch shape, `NO_TOOL_CALL` `Stop` shape, and shell exit-1 payload omission), `agy` CLI `1.5.26` (macOS `26.7.3`, isolated `HOME` with zero global plugins, `gemini-4-hydrogen-medium` and `gemini-4-hydrogen-high`: project-scope `.agents/plugins/harness-everything/` 5-hook load and execution, `SessionStart`/`PreInvocation` dedup, `PreToolUse` allow/deny for `run_command` + outside/inside `write_file` + inside `edit_file`, `PostToolUse` edit tracking + prose `result` without numeric `exitCode`, and `Stop` `NO_TOOL_CALL` `continue` → `allow` plus clean separate-session `allow` with `continuationActive: false`), Windows Desktop (app version unrecorded, `harness-everything` `1.0.1`: `SessionStart`, `PreInvocation`, and bounded 1-continuation `Stop`), `agy` CLI `1.5.16` (Windows: `--version`/`list`/`validate` only), `agy` CLI `1.5.17` (Windows: read-only `PostToolUse` and `NO_TOOL_CALL`/`allow` `Stop` captures), and `agy` CLI `1.5.21` (Linux Debian 13.7: global validation, installation, and discovery only; project-only and control sessions stopped at authentication), all under host-limited `PostToolUse` shell outcomes (the shell outcome limitation remains tracked in [#538](https://github.com/dyphn1/Harness-everything/issues/538)). The matcher retains `write_to_file` and `replace_file_content` only as Harness compatibility aliases for retired host names; it also accepts `multi_replace_file_content` as a Harness compatibility alias, though the official docs do not explicitly classify it. These names are not live-host gaps. Current tool names `write_file` and `edit_file` are both live-observed on macOS `agy` CLI `1.5.26`; Desktop App project-scope loading, `/hooks` TUI view, Linux lifecycle hooks, and live structured `exitCode: 0` shell verification credit remain unverified. OpenCode supports the **V2 plugin API only** (OpenCode 1.x / V1 is unsupported): V2 live evidence covers one isolated `2.1.4` (macOS 26.6.2) long-lived server lifecycle trace (V2 default-export load, V2 tool hooks, V2 event envelope + `session.execution.succeeded`, and completion → verification → reminder delivery; standalone `opencode run` exits before verification finishes), earlier `2.1.3` macOS server-log load-only and `2.1.4` macOS workspace traces, and two isolated `2.4.1` (macOS 26.7.3) long-lived server runs establishing observation recording + idempotent training export (router/context injection indirectly observed via the model emitting the injected label contract, not a full injection trace) and mid-turn live steering delivery shape (pre-fix witness for #450). A [2.4.1 Linux steering recheck](../../benchmarks/results/live-host/opencode-2026-12-02-450-steering/README.md) observed two explicit unknown dispositions for a shared execution and a valid sequential control; session create/delete reset, cancellation, global scope, npm-package install, and untested host/version combinations remain unverified, while the retained OpenCode 1.18.31 (macOS) project-scope `.js` loading and edit/verification state artifact is historical/unsupported V1 evidence only. No fresh artifacts exist yet for the other surfaces, managed-workspace import, or public OpenAI approval.

### Structured changes on Codex

A structured change that can be undone is left to the host. A merge, publish or deploy is recorded and left to the host too, unless a worker runs it. An overwrite, a change of access, making a repository public, and every delete and send is stopped. An explicit required Gate hint still gates. Mechanism tests cover this; it is not live-host coverage. See [Codex policy](codex-action-gate.md#structured-changes).

### Claude Code closing reminder

`verification-remind.js --claude` returns `hookSpecificOutput.additionalContext` at `Stop`, which Claude Code gives to the model and which continues the turn ([hook reference](https://code.claude.com/docs/en/hooks#stop)). Text on stderr at exit 0 stays in the transcript, so `workflow-stop-gate.js` does not reach the model on this host. One live check on macOS (2026-12-25, Claude Code with Haiku, three sessions): an edit without a check gave one reminder and the session then ended; an edit followed by `npm test`, and a question without edits, gave none. Windows is mechanism-tested only.

### Claude Code multi-agent warnings

On `PreToolUse` for `Bash`, `dispatch-remind.js` suggests `harness dispatch` and its reference before a direct one-shot agent launch. The hook adds context only. Mechanism tests cover the reminder.

Three hooks also speak to the model on Claude Code (#760): a team or tier-3 workflow that writes outside a linked worktree (once for each workflow), stage evidence that was not accepted (once for each stage and reason), and files outside the declared write set after a subagent call. They use `PreToolUse` and `PostToolUse` only: a live trace (2026-12-26, macOS, 2.1.358) showed that text at `SubagentStop` sends the subagent back to work, nine times in one call. The trace also showed that a matcher `Task` still matches the tool now named `Agent`. A subagent in the background is compared at `SubagentStop`, without text there; the main session gets the finding at its next prompt or shell or edit call. The notification of its end counts as such a prompt. Changes in a linked worktree of the subagent's own are not compared (live trace of 2026-12-30, macOS, 2.1.358). Delivery of the three texts is mechanism-tested.

### Secrets in tool output

`secret-mask.js` replaces a secret in tool output with `[harness-hidden:NAME]` before the model reads it. It looks at the output, not at the command: the leaks that led to it came from a process list and a dumped object. It runs after every tool and hides what it recognises: values of secret-named environment variables, random-looking values assigned to upper-case names such as `X_API_KEY`, common key formats, and private key blocks. Short or word-like passwords that are not in an environment variable are missed.

| Host | What happens | Evidence |
|---|---|---|
| Claude Code, command succeeded or file read | value replaced; also in the transcript file | one live session on macOS (2026-12-26, 2.1.358, made-up keys) |
| Claude Code, command failed | the host cannot replace this output, so the model is told that a secret was shown | same live session |
| Codex | result replaced through `decision: block` | mechanism test only |
| OpenCode, Antigravity | not covered | none |

On Claude Code, a new line with a placeholder is refused when the file holds a recognised secret. The original output still reaches the user's screen and host telemetry. This is a safety net, not a permission boundary.

### Codex CLI compact profile and Stop continuation

The default Codex profile retains full routing and workflow composition. Opt in per invocation:

```bash
HARNESS_CODEX_PROFILE=compact codex exec --sandbox workspace-write "Fix the bug and run the relevant tests."
```

- Eligible bounded Tier 2 work gets a compact prompt with the full topology deferred; complex/degraded/explicit topology routes and unresolved existing workflows retain the full contract. See [routing](../routing-workflow/routing.md#codex-cli-compact-profile).
- Compact SessionStart skips the redundant policy injection. A turn-correlated marker establishes the verification baseline and records a bounded Git workspace-content fingerprint where available.
- The registered Codex Stop carrier emits JSON and, for a compact turn missing objective evidence, requests `decision: "block"` once while `stop_hook_active` is explicitly false. For an explicit implementation request, a known unchanged workspace also warrants a continuation, even when a generic check passed. A continued turn, missing identity/guard, or verified task may stop. Full workflow completion remains a UI reminder (`systemMessage`).
- Standalone successful checks may be credited from a correlated structured CLI rollout `CommandExecution` completion when PostToolUse lacks an exit code. A later file change in the transcript invalidates that evidence; a later shell command does not, because its text does not tell whether it changed something; missing, unsupported, malformed or large (>4 MiB) transcripts remain unknown. Text output and model claims earn no credit.
- Neither asks when the last message ends with `STATUS: DONE` or `STATUS: BLOCKED: <reason>`. That is the finished report of a one-shot worker, and `codex exec -o` would keep only the answer to the question (#789).
- On every profile, `verification-remind.js` asks once for each edited version of a file, through the same `decision: "block"`, when the transcript shows a change without a later successful check. An unreadable or unknown transcript keeps it silent. The isolation, subagent scope and stage evidence reminders use `additionalContext`. This is package and mechanism evidence; no live Codex run has shown them yet.
- [Codex hook protocol](https://learn.chatgpt.com/docs/hooks#stop) and [live Luna comparison](../../benchmarks/results/live-host/codex-2026-12-19-704-compact/README.md). Package/mechanism and the isolated macOS CLI evidence have distinct scopes.

### Codex post-tool and subagent-stop hooks

Codex emits `PostToolUse` for both successful and failed shell commands. Harness
requires a structured zero exit status to credit shell verification or clear a
tracked shell failure. Text-only or missing status leaves verification and
recovery state intact and is audited as `unknown` for observed gated actions.
Edits are still tracked when the outcome is unknown because side effects may
already have occurred.

[Windows CLI 0.172.0 evidence](../../benchmarks/results/live-host/codex-2026-11-26-488-post-tool-use/README.md)
shows that UnifiedExec with PowerShell and Git Bash delivers only a string in
`PostToolUse.tool_response`. A command that yielded and then completed through
`write_stdin` delivered an empty string response on both shells. Structured exit
status appears in the separate CLI event stream. Automatic verification credit
through the hook depends on Codex exposing structured status in the hook payload.

Codex `SubagentStop` uses the documented JSON `systemMessage` field for a UI-only
warning when the scope audit detects a new violation. Each audit advances the
Git status baseline and replaces `subagent-scope-last.json`. A later silent stop
can therefore coexist with unresolved changes. The coordinator owns
[scope reconciliation before accepting the result](../../skills/workflow/team-run/references/execution-phases.md#verification-and-handoff),
even when the hook is silent. The source and package fixtures cover these
behaviors. Windows host delivery remains to be verified.

### Antigravity macOS project-scope lifecycle (#514)

[AGY CLI 1.5.26 evidence](../../benchmarks/results/live-host/agy-2026-12-08-514/README.md)
records isolated `HOME` (zero global plugins, `agy plugin list --json` = `[]`)
project-scope `.agents/plugins/harness-everything/` loading and 5-hook execution
on macOS `26.7.3` across both `gemini-4-hydrogen-medium` and
`gemini-4-hydrogen-high`: `SessionStart`, `PreInvocation` dedup, `PreToolUse`
allow/deny (`run_command`, outside/inside `write_file`, inside `edit_file`),
`PostToolUse` edit tracking (`lastEditAt` + `agyDirectMutationRevision`), and
`Stop` (`NO_TOOL_CALL`, `continuationActive: false`, `continue` → `allow` on S1
and immediate `allow` on a fresh S2 session). `PostToolUse` on `1.5.26` delivers
a prose `result` string without a structured numeric `exitCode`, so shell
verification credit remains tracked in [#538](https://github.com/dyphn1/Harness-everything/issues/538).

### Antigravity Linux plugin loading

[AGY CLI 1.5.21 evidence](../../benchmarks/results/live-host/agy-2026-12-02-linux-loader/README.md)
records validation, global installation and enabled-plugin discovery on
Debian 13.7. The project-only and clean control sessions stopped at
authentication before lifecycle evidence was available.

### Antigravity Windows shell handoff

[AGY CLI 1.5.17 evidence](../../benchmarks/results/live-host/agy-2026-11-26-516-read-only/README.md)
records live delivery of two read-only Windows shell probes to the packaged
AGY hooks. Both probes left edit and verification timestamps unset, and the
patched Stop hook allowed termination. These payloads omitted structured exit
status, so they could not grant automatic verification credit.

### Routing contract vs. host evidence

The workflow plan controller rejects present non-array required/optional binding declarations before recording a requirement plan. This input-validation contract is covered by deterministic mechanism tests and does not change live-host evidence status.

The repository routing contract uses **step-scoped workflow selection**. Normalized keyword/domain signals help compose ordered requirements but never select or load document paths. Each step/stage declares its required and optional skill/reference bindings; only active bindings are disclosed, and required bindings resolve before the step/stage passes. Unknown or unavailable required bindings stay visible and unresolved; missing evidence produces reminders rather than a persistent workflow lock.

This is a **repository/agent contract**, not an automatic upgrade to any platform row below. A hook can prove that the contract was injected and record an agent's binding disposition; neither proves that a live host actually loaded or followed the referenced content. Instruction-only surfaces can carry the same rule without mechanically enforcing it. Promoting behavior to live-host compliance requires retained host/session evidence under the #82 compatibility program. Claude and local OpenAI packages carry workflow entry/completion **reminders** plus independent permission boundaries, but this package/mechanism change does not upgrade `platform-compatibility.json` live-host status values. See [workflow runtime](../routing-workflow/workflow-runtime.md) for scope, worktree isolation, and failure behavior. OpenCode and instruction-only/public Skills-only surfaces do not acquire equivalent runtime gating. Shell inspection is not a filesystem sandbox; absent hooks, agent-writable state, and indirect script effects remain limits.

### Action-gate mechanism vs. host semantic boundary

Structured changes that can be undone are left to the host at the mechanism level:
their descriptor remains a mutation (not read/safe), and no Harness consent or
`permissionDecision` is emitted. Native agent task-scope authorization and native
permissions stay authoritative; an explicit required `actionGate` hint still gates.
This is a deterministic mechanism change, not live-host proof, and does not
upgrade any platform row's live-host status.

### Full-corpus conflict-check (mechanism only)

The `doc-check check --conflict-assessment` command runs document lifecycle lint across the full governed and legacy corpus and requires `--base` as an exact commit SHA. Its ordinary result describes recorded and structural conflicts; prose contradictions remain with independent quality review. Historically, while the now-retired E1 pilot was active, a complete conflict-free result could produce a `conflict-check` event bound to obligation scope, corpus paths and digests, config bytes, base commit, and workflow snapshot. That workflow credit is retired under #553 and is no longer emitted. The mechanism tests do not establish live-host behavior or change the platform matrix's live-verification status.

### Self-evolve workspace resolution (mechanism only)

Source and packaged plugin experience-review entrypoints use installation-relative canonical workspace helpers and the same workspace/session state path. Missing helpers, unresolved identities, and unusable state paths fail explicitly; only absent candidate directories yield an empty list. The [resolver contract](../../skills/learning/experience-review/references/memory-resolution.md#workspace-helper-and-diagnostics) and source/package subprocess regressions establish deterministic mechanism coverage, not a live-host upgrade. Existing memory authorization remains required.

### Error-ledger lesson injection (mechanism only, #394)

A shared matcher (`hooks/scripts/lib/experience-match.js`) selects workspace ledger lessons whose `match` rules fit a `git commit` action (optionally after `-C`, `-c`, `--git-dir=`, `--work-tree=`, `--no-pager` or `-P`), alone or as one segment of a bounded top-level list joined by `;`, `&&`, `||` or `|` (#506); wrapped commands (`sudo`, `env`), substitution, subshells, background `&` and multi-line commands stay silent (#502) or its commitlint failure; rules are read from the generated index row and checked against the record's frontmatter binding, and the host carriers add the record's Cue and Lesson as model context: Claude Code `PreToolUse` and `PostToolUseFailure` for the `Bash` and `PowerShell` tools (`hooks/scripts/experience-deliver.js`; PowerShell commands go through the same POSIX-style parser, so the `&` call operator, `$(...)`, parentheses, backticks and multi-line commands stay silent, quoted Windows paths ending in `\` stay silent, and `;`-separated statements inside a script block without parentheses are read as a list, so a `git commit` there matches even when the block is only defined; #690), Codex `PreToolUse` and `PostToolUse` with outcome classification (`hooks/scripts/codex-experience-deliver.js`, packaged and user-hook compatibility paths), and OpenCode V2 tool `execute.before/after` selection delivered through the next `context` hook, i.e. after the action. OpenCode 1.x / V1 is unsupported; lesson delivery targets the OpenCode V2 plugin API only. Delivery is bounded, deduplicated per session and phase, fail-open, and never changes a tool result or permission. Deterministic mechanism tests cover all three carriers. [Claude Code live evidence](../../benchmarks/results/live-host/claude-2026-11-21-ledger-lesson/README.md) (2.1.330, one run) shows both contexts in the model request that follows the commit, so the action lesson arrives after the first attempt. [OpenCode 2.4.1 (macOS, long-lived server) live evidence](../../benchmarks/results/live-host/ledger-pairs-2026-11-28/README.md) shows the E-0003 Cue/Lesson reaching the next `context` hook after a matched `git commit` (6/8 arms, after the action); Claude Code `PowerShell` tool live receipt remains `UNCHECKED` (mechanism tests reuse the Bash commitlint output, so the PowerShell failure text shape is unverified); Codex live receipt on a real `git commit` remains `UNCHECKED` (the F run used a prepared-commit protocol, so the carrier was not triggered).

### Board card and stored lessons (#732)

The same Claude Code and Codex carriers also deliver the current board card and the lessons in `~/.harness/experiences` and `<repo>/.harness/experiences`, through `hooks/scripts/lib/work-context.js` and the shared `v2/lib` runtime, which the Codex package includes. They run at `SessionStart`, `UserPromptSubmit` and `PreToolUse` (`Bash`, `PowerShell`, `Edit` and `Write` on Claude Code; `Bash`, `PowerShell` and `apply_patch` on Codex). After a command (`PostToolUse` for `Bash` and `PowerShell`, and `PostToolUseFailure`, on Claude Code; `PostToolUse` for `Bash` on Codex) the carriers do one thing for the board: record an exact run of the card's `accept` command and return the `Next:` line. Codex text-only responses have no exit code and record nothing. This path is [mechanism-tested](../../ci/board-close-own-run-behavior.test.js); one [live Claude Code run](../../benchmarks/results/live-host/claude-2026-12-24-board-and-lessons/README.md#a-card-closed-by-the-sessions-own-run) closed a card and showed the next one. On Codex 0.180.0 a [live run](../../benchmarks/results/live-host/codex-2026-12-25-board-and-status/README.md) confirmed that nothing is recorded, so the card names `verify --item` there. Delivery fails open, is limited to three lessons per event, and is not repeated for the same moment until the session starts again. It stays silent for an event the user registered the V2 hooks for directly. [Mechanism tests](../../ci/experience-work-context-behavior.test.js) cover both carriers and the staged Codex package. One [live Claude Code session](../../benchmarks/results/live-host/claude-2026-12-24-board-and-lessons/README.md) (2.1.358, macOS, Harness 1.23.0) received the card at the start, and the matching lesson at the prompt and again before the command. A [live Codex session](../../benchmarks/results/live-host/codex-2026-12-25-board-and-status/README.md) (0.180.0, macOS, Harness 1.25.2, user-level hooks) received the same. OpenCode and Antigravity do not deliver them.

## Current capability summary

| Platform surface | Standalone skills | Plugin support | Hooks/lifecycle | Project scope | Global scope | Current evidence boundary |
| --- | --- | --- | --- | --- | --- | --- |
| Codex | `Supported` | `Mechanism verified` | `Partial`: user-hook compatibility capture is live-verified for `UserPromptSubmit` and `Stop` on one Windows Codex CLI host; native plugin hooks remain mechanism-verified | `.agents/skills/`, `AGENTS.md` | `~/.agents/skills/` | [Live evidence](../../benchmarks/results/live-host/codex-2026-10-13/README.md) verifies two consecutive turns on Codex CLI 0.162.1; a [second run](../../benchmarks/results/live-host/codex-2026-12-25-board-and-status/README.md) on 0.180.0 (macOS) shows user-level `SessionStart`, `UserPromptSubmit` and `PreToolUse` context reaching the model. Native plugin mounting, other lifecycle events, and other versions remain unverified. |
| Antigravity (AGY) | `Supported` | `Partial` (`Mechanism verified`; global Desktop App `2.34.0` load and `agy` CLI `1.5.15` `validate`/`list --json` live-verified on macOS, plus isolated project-scope `.agents/plugins/harness-everything/` load with zero global plugins on `agy` CLI `1.5.26` macOS, `agy` CLI `1.5.16` `validate`/`list --json` on Windows, and CLI `1.5.21` global validation, installation and discovery on Linux — project-only probe stopped at authentication; `validate --strict` fails on 2 multi-host warnings) | `Partial`: `Mechanism verified` for all adapters; Desktop App `2.34.0` (macOS) live-verified `SessionStart`, `PreInvocation` dedup, `PreToolUse` (`write_file`/`run_command`), `PostToolUse` edit tracking, and `Stop`; `agy` CLI `1.5.26` (macOS, isolated `HOME`, `gemini-4-hydrogen-medium` & `high`) live-verified project-scope 5-hook execution including `PreToolUse` allow/deny (`run_command`, outside/inside `write_file`, inside `edit_file`), `PostToolUse` edit tracking, and `Stop` (`NO_TOOL_CALL`, `continuationActive: false`, `continue` → `allow` + clean S2 `allow`); `agy` CLI `1.5.15` (macOS) observed `validate`/`list --json`, temporary `probe-hooks` firing 5 hooks, `write_file` dispatch shape, `NO_TOOL_CALL` `Stop` shape, and shell exit-1 payload omission; Windows Desktop (app version unrecorded, `harness-everything` `1.0.1`) live-verified `SessionStart`, `PreInvocation`, and bounded 1-continuation `Stop`, while Windows `agy` CLI `1.5.16` observed `--version`/`list`/`validate` only and Windows `agy` CLI `1.5.17` observed read-only `PostToolUse` and `Stop` (`NO_TOOL_CALL`, `allow`) shell probe captures; `PostToolUse` lacks structured numeric `exitCode` on shell outcomes across macOS Desktop `2.34.0`, macOS CLI `1.5.15`/`1.5.26` (prose `result` only on `1.5.26`), Windows Desktop, and Windows CLI `1.5.17`, so unknown shell outcomes grant no verification credit (`exitCode === 0` required); Harness matcher aliases include `write_to_file` and `replace_file_content` for the retired host names, plus `multi_replace_file_content` (not explicitly classified by the official docs); these are not live-host gaps; current tool names `write_file` and `edit_file` are both live-observed on macOS CLI `1.5.26` | `.agents/plugins/harness-everything/`, `.agents/rules/AGENTS.md` | `~/.gemini/config/plugins/harness-everything/` | [Mechanism evidence](../../benchmarks/results/live-host/agy-2026-11-22/README.md) + [macOS partial live-host evidence](../../benchmarks/results/live-host/agy-2026-11-23/README.md) + [Windows partial live-host evidence](../../benchmarks/results/live-host/agy-2026-11-25/README.md) + [Windows CLI 1.5.17 read-only shell evidence](../../benchmarks/results/live-host/agy-2026-11-26-516-read-only/README.md) + [Linux CLI loader evidence](../../benchmarks/results/live-host/agy-2026-12-02-linux-loader/README.md) + [macOS CLI 1.5.26 project-scope evidence](../../benchmarks/results/live-host/agy-2026-12-08-514/README.md); Desktop App project-scope loading, `/hooks` TUI view, Linux lifecycle hooks, and live structured shell `exitCode: 0` verification credit (#538) remain open in issue #514. |
| ChatGPT / OpenAI Plugin | `Unknown` for a repository-local standalone path | `Mechanism verified` | `Partial`: local Work/Codex hooks are separate from ordinary Chat | Managed workspace marketplace | Not established | The public Skills-only bundle is mechanically reproducible; import, approval, and live behavior remain `Unknown`. |
| Claude Code | `Supported` | `Supported` | `Mechanism verified` for Harness configuration | `.claude/skills/` | `~/.claude/skills/` | Mechanism tests cover native Claude surfaces and plugin sync. Live observations cover [lesson delivery on 2.1.330](../../benchmarks/results/live-host/claude-2026-11-21-ledger-lesson/README.md) and, on macOS 2.1.358, subagent behavior and secret masking as described above. |
| OpenCode | `Supported` | `Partial` (V2 plugin API only; OpenCode 1.x / V1 unsupported; V2 default-export load verified live on OpenCode 2.1.3 macOS via server-log only, in the 2.1.4 macOS 26.6.2 V2 lifecycle trace and 2.1.4 macOS workspace trace, and in the 2.4.1 macOS 26.7.3 long-lived server runs; full router injection trace remains mechanism-tested on V2) | `Partial` (V2 default-export load, V2 tool hooks, V2 event envelope + `session.execution.succeeded`, and completion → verification → reminder delivery on a long-lived server are live-observed on OpenCode 2.1.4 macOS 26.6.2; observation recording + training export — with router/context injection indirectly observed as the model emitted the injected label contract — and mid-turn live steering delivery shape are live-observed on OpenCode 2.4.1 macOS 26.7.3 on a long-lived server; E-0003 experience-deliver context delivery after a matched `git commit` is live-observed on OpenCode 2.4.1 macOS (paired run, after the action); full router/context injection trace, lesson delivery before the action, session create/delete reset, and cancellation remain mechanism-verified only; retained 1.18.31 project-scope `.js` loading and edit/verification state artifact is historical/unsupported V1 evidence) | `.opencode/skills/`, `.agents/skills/`, `.opencode/plugins/` | `~/.config/opencode/skills/`, `~/.agents/skills/`, `~/.config/opencode/plugins/` | **V2-only support boundary (#453):** OpenCode V2 plugin API family only (OpenCode 1.x / V1 unsupported; no validated minimum patch version claimed). Tested V2 live observations: an isolated [OpenCode 2.1.4/macOS 26.6.2 V2 lifecycle trace](../../benchmarks/results/live-host/opencode-2026-11-24-v2-lifecycle/README.md) (one host/version/run establishing V2 default-export load, V2 tool hooks, V2 event envelope + `session.execution.succeeded` completion, and completion → verification → reminder delivery on a long-lived server; `opencode run --standalone` exits before verification finishes), V2 default-export load on OpenCode 2.1.3 (macOS, 2026-10-23, server-log evidence only), a separate [OpenCode 2.1.4/macOS session workspace trace](../../benchmarks/results/live-host/opencode-2026-11-15-workspace/README.md) observing `ctx.session.get({sessionID})` returning `location.directory` for two sessions matching setup (no mismatch test or V2 hook fire), and two isolated OpenCode 2.4.1/macOS 26.7.3 long-lived server runs (`OPENCODE_PASSWORD` required): [turn → export trace](../../benchmarks/results/live-host/opencode-2026-11-28-397-turn-export/README.md) (observation recording for two turns + idempotent training export; router/context injection indirectly observed as the model emitted the injected label contract, not a full injection trace) and [steering trace](../../benchmarks/results/live-host/opencode-2026-11-28-450-steering-trace/README.md) (mid-turn live steering delivery shape, witness-only for #450). Full router/context injection trace, ledger lessons before a commit, session create/delete reset, cancellation, and workspace mismatch handling remain mechanism evidence only. [Retained historical/unsupported V1 evidence](../../benchmarks/results/live-host/opencode-2026-09-16/README.md) (OpenCode 1.18.31, macOS) documents project-scope `.js` loading and edit/verification state in one V1 host session, with a post-reset final snapshot, hard lock only an interactive observation with no retained blocked-tool trace, and operator-seeded then agent-rewritten reflection; it is preserved as historical/unsupported evidence only and does not establish current V2 support. `.mjs` auto-discovery is silently ignored (issue #127); global scope, npm-package installation, and other host versions remain unverified (as do other OSes). |
| GitHub Copilot agent surfaces | `Supported` | `Unknown` for a Harness-specific plugin install | `Unknown` | `.github/skills/`, `.agents/skills/`, repository instructions | `~/.copilot/skills/`, `~/.agents/skills/` | GitHub Agent Skills paths and installer behavior are checked; no live Copilot session or plugin install is preserved. |
| Cursor | `Supported` | `Mechanism verified` for the portable package shape | `Unknown` for Harness | `.cursor/skills/`, `.agents/skills/` | `~/.cursor/skills/`, `~/.agents/skills/` | Official paths and package shape are checked; Cursor plugin loading and hooks remain unverified. |
| Continue.dev | `Unknown` for standalone `SKILL.md` discovery | `Unknown` | `Unknown` | `.continue/rules/` is documented; `.continue/skills/` is only an installer candidate | `~/.continue/skills/` is only an installer candidate | The reviewed official docs establish rules, not an Agent Skills host contract. |
| Hermes Agent | `Supported` | `Unknown` | `Unknown` | `.hermes/skills/` or trusted `.agents/skills/` | `~/.hermes/skills/` | Skill installation and ownership are tested; project loading still follows Hermes trust, and no live session is preserved. |

The full ten-dimension entries and official source URLs are in [platform-compatibility.json](platform-compatibility.json). “Supported” in the standalone-skills column refers to the host’s documented skill surface plus the repository’s verified path contract; it does not mean that a live Harness session was run on every platform.

### Claude Code Fable entrypoint boundary

The Claude plugin registers `./team-run` as the public team skill. The nested `profile-deep`, `profile-standard`, `profile-light`, and `command-safety` directories are reference contracts inside that skill tree; they are not independently registered or host-routable Claude skills. The legacy prompts `fable on opus`, `fable on sonnet`/`sonnect`, and `fable on haiku` select Fable behavior profiles (orchestrator/reasoning/mechanical), not branded runtime models. `model-selector.js` records the profile and separately evaluates the host-specific advisory runtime floor; a below-floor or unknown runtime does not block Fable by itself.

The router distinguishes bounded profile explanations from Fable execution. Supported lookup prompts select `solo-direct` and `references/profile-lookup.md`; the public skill dispatches before loading stage references. Entire explanation, format and negative-constraint clauses are checked against a bounded lookup vocabulary; comma/and-separated canonical output fields remain lookup data. Unknown continuations, same-clause actions (including `before`/`after`), mixed execution or macro scope retain execution routing and required invariants. This is a deterministic routing and packaged instruction contract, not a host-enforced reference-read limit or a measured token-cost guarantee.

The nested command-safety file is also not an always-on carrier. Fable agents that need those rules carry them inline; any non-Fable surface must load, copy, or inject the rules through a carrier the host actually executes before claiming that they apply there.

## Installer target contract

The general installer’s target paths are tested independently from host discovery. This prevents a successful file copy from being reported as proof that an agent will load the file.

| Installer target | Project scope | User/global scope | Host-support note |
| --- | --- | --- | --- |
| Claude Code | `.claude/skills/` | `~/.claude/skills/` | Official skill locations |
| Cursor | `.cursor/skills/` | `~/.agents/skills/` | Official Agent Skills compatibility path |
| GitHub Copilot agent surfaces | `.github/skills/` | `~/.agents/skills/` | Official project/global Agent Skills paths |
| Codex | `.agents/skills/` | `~/.agents/skills/` | Official Agent Skills paths; `AGENTS.md` is separate instruction context |
| Antigravity (AGY) | `.agents/plugins/harness-everything/` | `~/.gemini/config/plugins/harness-everything/` | Native Customization System plugin path and lifecycle hooks |
| Continue.dev | `.continue/skills/` | `~/.continue/skills/` | Installer adapter candidate; host discovery is `Unknown` from reviewed official docs |
| Hermes Agent | `.agents/skills/` | `~/.hermes/skills/` | Project loading is subject to Hermes trust |

These targets apply to both default link mode and explicit `--copy` mode. A canonical store is only a deduplication detail; it cannot make an unsupported host path supported. Install/uninstall tests also protect user-owned files and cover Linux, Windows, and macOS round-trip fixtures.

The advisory installer text generated for Codex/Cursor/Copilot/Continue/Hermes carries the same step-scoped binding rule. That proves only what Harness writes, not that the host/model loaded or followed an active binding.

## Codex / local OpenAI plugin boundary

Codex has two paths that must not be collapsed:

1. The general `--codex` installer, selected with `install --codex --local`, writes advisory `AGENTS.md` plus repo-scoped skills under `.agents/skills/`. Its generated instructions require resolving bindings declared for the active step, but this remains instruction-governed.
2. The local OpenAI plugin at `plugins/harness-everything/` packages the skills plus lifecycle hooks for session start, prompt routing, supported local tool calls, subagent lifecycle, and stop verification. Those hooks are mechanically checked. A separate live run verifies the user-hook compatibility fallback for prompt/stop observation only; native plugin hook mounting remains unverified.

The consistency job also generates a standalone Codex/Antigravity package from canonical sources and host-specific manifest inputs, checks it against the locally generated package, and runs its isolated SessionStart entry. The package is generated, not tracked; the release publishes it to the `host-plugin` branch for the Codex marketplace. See [distribution migration evidence](openai-plugin.md#generated-host-distribution-706) for the CI artifact and marketplace migration boundary.

The package remains subject to the host’s hook review/trust flow. The retained Codex CLI session proves that the selected user-level observation hooks were trusted and fired on one Windows setup; it does not prove that the model loaded or followed an active binding or that another ChatGPT/Codex installation loaded the same hooks.

### Native plugin install/update synchronization

Use `harness update` to inspect installed hosts, or `harness update --dry-run` to preview changes. The CLI supports user plugins for Claude Code, Codex, Antigravity and OpenCode V2. Installer fixtures check package files and migration. Live host evidence is listed above.

For explicit marketplace synchronization on Claude Code, Codex and Antigravity, use the lower-level command below.

```bash
# POSIX shells / Git Bash
npx harness-everything plugin-sync
# or, from a checkout:
./scripts/plugin-sync.sh

# Windows PowerShell
npx.cmd harness-everything plugin-sync
# or, from a checkout:
node scripts/plugin-sync.js
```

The command detects Claude Code, Codex and Antigravity independently (`--host claude|codex|agy` limits it to one), ensures the Harness marketplace is configured, reads the installed-plugin state, then refreshes that marketplace before choosing the operation:

- absent plugin → install;
- existing Claude Code plugin → `claude plugin update harness-everything@harness-everything`;
- existing Codex plugin → `codex plugin marketplace upgrade harness-everything`, then one `codex plugin add harness-everything@harness-everything` if the installed version still differs from its `git-subdir` source (Codex leaves the plugin alone when the marketplace is already current);
- host without the plugin subcommands at all (a Codex build shipping only `codex plugin marketplace`) → register the marketplace source, then skip with an actionable capability-boundary reason;
- unknown plugin state → fail closed, with no blind install/re-add.

Mutating commands are issued with the current option set and retried without any option the host rejects, covering both commander wording (`unknown option '--json'`) and clap wording (`unexpected argument '--json' found`), so older Claude and Codex builds stay supported.

The installed branch is intentionally an update branch even when the current release is already the newest version; the host command may report “already latest.” Codex marketplace upgrade is the current native refresh operation. After successful Codex plugin install/update and verification, `plugin-sync.js` reads the installed plugin's tagged JSON source. It refreshes compatibility hooks for `source: "local"` with an absolute filesystem path, and for `source: "git-subdir"` (the Harness marketplace since #706) by fetching the reported URL at its `ref` or `sha` into a temporary directory and copying from the reported repository-relative path, refusing a version that differs from the installed one; `git`, `npm`, `remote`, unknown or missing variants, a `git-subdir` without URL or ref, and relative local paths fail closed before the installer runs. It never reinterprets a repository subdirectory relative to the sync process working directory. Antigravity has no host CLI step: the package is copied atomically to an existing project (`.agents/plugins/harness-everything`) or global (`~/.gemini/config/plugins/harness-everything`) plugin directory, defaulting to the global one; from a Git checkout the copied package is generated fresh. An ownership/configuration error also makes Codex sync report failure. The installer does not alter trust state or private `config.toml`. Deterministic tests cover this source-shape policy; live Codex marketplace source reporting/sync remains unverified. The separate compatibility fallback has one retained live dispatch artifact on Windows, as recorded in the matrix.

On Windows, the synchronizer resolves `codex`/`claude` the same way an interactive shell does: it walks `PATH` directories in order and tries `PATHEXT` extensions within each directory before moving on, so directory order — not which candidate happens to be a directly launchable `.exe` — decides the match. This matters because Node's non-shell `spawnSync` cannot execute a `.cmd`/`.bat` shim directly and, left to its own resolution, can silently prefer an unrelated, older standalone `.exe` elsewhere on `PATH` over a newer npm-installed shim with no error to signal it. Only the one case Windows genuinely requires an interpreter for — a resolved `.cmd`/`.bat` target — is run through `ComSpec`, using the already-resolved absolute path rather than re-resolving the bare command name.

### Explicit Codex user-hook compatibility fallback

Current Codex documentation supports lifecycle hooks for manually installed Codex desktop plugins and requires users to review and trust non-managed hook definitions. The retained codex-cli 0.157.1 evidence records plugin_hooks as removed, so the user-hook compatibility installer remains necessary for that CLI path. Harness provides the compatibility path alongside the native plugin package:

```bash
harness codex-hooks install
harness codex-hooks status
harness codex-hooks uninstall
```

The installer copies the current packaged runtime into `$CODEX_HOME/harness-everything/compat-hooks/` and merges absolute-path entries into `$CODEX_HOME/hooks.json`. harness codex-hooks status reports `inactive` when the compatibility hooks are absent, or `configured-unverified` when their files are healthy; it cannot read Codex trust state. A successful Codex run of plugin-sync.js installs or refreshes this copy automatically. The installer does **not** modify `config.toml`, trust hashes, approval policy, or hook enablement. Codex must still show/review/trust the resulting non-managed hooks through its normal `/hooks` flow.

Updates retain at most two fingerprinted runtimes: the current runtime and the immediately previous distinct runtime. A third distinct install collects the oldest; sessions older than one update must restart. Reinstalling the same fingerprint preserves an intact previous runtime and drops a missing or modified one. `status` reports current and previous runtime file integrity separately and is unhealthy while a recorded previous runtime is missing or modified; this is filesystem health, not Codex hook trust or dispatch. Install, update, and uninstall hold an exclusive `compat-hooks.lock` directory for the whole manifest-read → runtime → hooks/manifest commit → collection transaction, so concurrent installers serialize instead of collecting each other's runtime. Each lock directory is created atomically together with its owner token. Acquisition and stale reclaim run under a short-lived `compat-hooks.lock.guard`, stale ownership is revalidated inside it, and a lock is removed only when it still carries the exact token judged stale; release likewise removes only the releasing holder's token. A lock or guard left by a dead local process is reclaimed, and a live lock times out (60 s) before any write. Uninstall removes all retained Harness-owned runtimes. Command paths remain fingerprinted: updates may require normal Codex hook review again; Harness does not bypass that security decision.

Installs of a plugin source tracked by a linked Git worktree refuse before writing. For an ordinary checkout, only modified or untracked files inside the plugin source subtree cause refusal. The runtime is built from the subtree's Git-tracked files, so `.gitignore`-excluded files (for example `.DS_Store` or `__pycache__`) are neither copied nor fingerprinted and do not block installation. The operator can explicitly pass `--allow-unreleased-source`. Packaged copies whose plugin manifest is not tracked by an enclosing repository remain supported, including copies inside an unrelated dirty repository. The mechanism and self-regression runners give child processes temporary HOME/USERPROFILE and CODEX_HOME directories. Tests must pass temporary Codex homes or mock the hook installer; mocking host commands alone does not isolate filesystem writes.

By default, update and uninstall remove only exact entries recorded in the Harness compatibility manifest. If an installed Harness entry was edited after installation, restore it before retrying. These operations preserve other user hooks.

For #457, `harness codex-hooks status` lists candidate `legacyTierRouterHooks` in the Codex user hooks file, even before compatibility hooks are installed. After reviewing the list, run `harness codex-hooks install --remove-legacy-tier-router` to remove direct Node invocations of the npx-cached Harness `tier-classify.js` from `UserPromptSubmit` and install or refresh the JSON adapter in the same operation. Other handlers in the same hook group are preserved. Ordinary installs and automatic plugin sync preserve these unmanaged entries. Review the resulting hook sources and trust in Codex with `/hooks`.

The compatibility path registers hook commands in Codex user configuration and covers the missing plugin-mount route where user hooks dispatch. It does not repair a Codex carrier that fails to dispatch `PreToolUse` at all; those host-level execution-path limitations remain a live compatibility boundary.

The public OpenAI Skills-only plugin is narrower again. Its ZIP contains the packaged `skills/` tree and referenced files, but not the local `.codex-plugin` lifecycle hooks. Public submission readiness is therefore a package/form contract, not evidence of public-directory approval or live hook execution.

### Codex prompt pass-through and authorization (mechanism only)

Codex `UserPromptSubmit` prompts pass through to the normal router unchanged;
Harness does not parse or intercept a fixed approval syntax. Native agent
task-scope authorization and native permissions remain authoritative. Structured
changes that can be undone are left to the host at the mechanism level:
their descriptor remains a mutation (not read/safe), and no Harness consent or
`permissionDecision` is emitted. What can be repaired is recorded, and stopped only
for a worker. All other risky actions remain hard PreToolUse blocks; an explicitly required `actionGate` hint still gates. These are
deterministic mechanism changes, not live-host proof. Codex ask-style decisions
are not supported.

## Install/uninstall ownership boundary

The general installer merges shared files only through Harness-owned markers and removes only manifest-tracked artifacts. Malformed configuration and pre-existing user-owned files fail closed. Install/uninstall round-trip coverage protects user skills and runs on Linux, Windows, and macOS fixtures.

## OpenCode boundary

Harness supports the **OpenCode V2 plugin API only**; OpenCode 1.x / V1 is
unsupported (#453). The plugin module (`opencode-plugin/index.mjs`, installed
under a `.js` filename) default-exports `{ id: "harness.enforcement", setup(ctx) }`
as its only public surface and registers `ctx.session.hook("prompt|context")`,
`ctx.tool.hook("execute.before|after")`, and `ctx.event.subscribe()` through
the OpenCode V2 plugin context, backed by a private internal enforcement core.
No public V1 factory export, V1-only event fallback (such as host
`session.idle` or legacy top-level/nested session-id fallbacks), V1 hook
registration, or compatibility mode is supported; reintroducing V1 support
requires an explicit owner-approved support-contract change. OpenCode V2
rejects named-export-only plugins with `Plugin must export a default definition
with an id and an effect or setup function`.

The supported boundary is the **V2 API family**; exact tested versions are
recorded separately rather than claiming a validated minimum patch version or
coverage of every V2 release:

The plugin exposes `harness_workflow` as a V2 workflow controller tool. Its
permission entry is `{"action":"harness_workflow","resource":"*","effect":"allow"}`
and must follow a matching broad deny; `external_directory` remains denied and
the shell allow list stays intact. The permission decision is asserted for the
host session and agent. Live on OpenCode 2.6.7, macOS only: the
[allow and deny runs](../../benchmarks/results/live-host/opencode-2026-12-29-827-workflow-tool/README.md)
of 2026-12-29.

- **OpenCode 2.1.3 (macOS, 2026-10-23):** server-log load-only evidence showing
  the named-export failure and recovery after switching to the V2 default
  export (no hook-fire artifact).
- **OpenCode 2.1.4 (macOS, 2026-11-15):** a separate [workspace trace](../../benchmarks/results/live-host/opencode-2026-11-15-workspace/README.md)
  observing `ctx.session.get({sessionID})` returning `location.directory` for
  two sessions whose directories matched setup; it establishes field
  availability only, not mismatch handling or V2 hook behavior.
- **OpenCode 2.1.4 (macOS 26.6.2, 2026-11-24):** an isolated [V2 lifecycle trace](../../benchmarks/results/live-host/opencode-2026-11-24-v2-lifecycle/README.md)
  (one host/version/run on a long-lived `opencode serve` + `opencode run --server`)
  establishing V2 default-export loading, V2 tool hooks (`tool.execute.before/after`),
  the V2 event envelope (`{id, created, type, durable, data}`) and
  `session.execution.succeeded` completion type, and completion → verification →
  reminder delivery. Standalone `opencode run --standalone` shuts down before
  verification finishes. Not exercised in this run: router/context injection,
  observation recording, ledger lessons, session create/delete reset, cancellation,
  global scope, npm-package install, other OpenCode versions, and Windows/Linux.
- **OpenCode 2.4.1 (macOS 26.7.3, 2026-11-28):** two isolated long-lived server
  runs (`opencode serve --hostname 127.0.0.1` + `opencode run --server`; 2.4.1
  requires `OPENCODE_PASSWORD`):
  - [Turn → export trace (#397)](../../benchmarks/results/live-host/opencode-2026-11-28-397-turn-export/README.md):
    establishes live observation recording for two consecutive turns in one
    session and idempotent `system-one-cycle` training import/export
    (`persisted: 2` → `persisted: 0, duplicate: 2`, identical export IDs,
    `acceptanceRate: 1`). Router/context injection was indirectly observed
    (model emitted the injected label contract), not a full injection trace.
  - [Steering trace (#450)](../../benchmarks/results/live-host/opencode-2026-11-28-450-steering-trace/README.md):
    establishes mid-turn live steering delivery shape (`prompt` +
    `session.inbox.enqueued` + `session.inbox.delivered`, steered message in the
    next `context` of the same execution, no new `session.execution.started`, one
    `session.execution.succeeded` covering both prompts; sequential post-settle
    control receives its own `execution.started` + `succeeded`). Witness-only for
    #450 observation overwrite/drop; no product fix this round.

- **OpenCode 2.4.1 (Debian 13.7, 2026-12-02):** a
  [steering recheck](../../benchmarks/results/live-host/opencode-2026-12-02-450-steering/README.md)
  used a real long-lived server with a scripted local model endpoint. Two
  distinct delivered prompts shared one execution and each recorded
  `final-message-unavailable`. The next execution recorded a valid label.

- **OpenCode 2.4.1 (macOS, 2026-11-28):** in the
  [ledger pairs](../../benchmarks/results/live-host/ledger-pairs-2026-11-28/README.md) a lesson reached
  the next `context` hook after a matching `git commit` in 6 of 8 runs. It came after the commit; delivery
  before a commit, and an effect on the agent, were not shown.

The macOS and Linux traces cover the lifecycle paths described above. The adapter
has deterministic V2 mechanism coverage (`ci/hosts-opencode-plugin-behavior.test.js`,
V2 edit/verification/reminder/state shapes;
`ci/hosts-opencode-entrypoint-behavior.test.js`, V2-only export contract and
lifecycle shapes; `ci/predictor-opencode-observations-behavior.test.js`, router
injection, fail-open router diagnostics on launch or runtime failure, turn
capture, malformed-label export counts, and opt-out). Full router/context
injection trace, ledger lessons before a commit, session create/delete reset, cancellation,
and workspace mismatch handling remain mechanism evidence only; global scope,
npm-package install, and untested host/version combinations remain unverified.

The OpenCode install recipes in [`opencode-plugin/README.md`](../../opencode-plugin/README.md)
copy the entry as `plugins/harness-enforcement.js` beside a complete flat
`harness-everything/` bundle. `ci/hosts-opencode-install-recipe-packaging.test.js` executes
the documented global and external-project command blocks in isolated
directories, including the hidden bundle markers, then loads the copied plugin
and checks that its router runs without an unavailable-runtime diagnostic. This
is deterministic mechanism evidence for the documented placement. One live
OpenCode `2.4.1` macOS run of both recipes in a clean HOME and external project
([live trace](../../benchmarks/results/live-host/opencode-2026-12-13-662-install/README.md))
shows router invocation and session/observation persistence; other versions,
OSes and npm-package install remain unverified, and user visibility of the
degraded notice is not established.

**Historical / unsupported V1 evidence:** retained evidence from the retired V1
era documents project-scope `.js` loading and edit/verification state on
OpenCode 1.18.31 (macOS): [live-host evidence](../../benchmarks/results/live-host/opencode-2026-09-16/README.md).
That snapshot predates #190 and #453 and is preserved as historical/unsupported
evidence only — never promote it to current V2 capability evidence. Its final
snapshot is post-reset, the old hard lock was only an interactive observation
with no retained blocked-tool trace, and the old reflection was operator-seeded
then agent-rewritten (so it proves no behavioral effect). The forced Rule-of-3
reflection gate has since been retired; current package and mechanism checks
cover that retirement, with no post-retirement live-host run preserved. `.mjs`
auto-discovery is silently ignored (issue #127). Global scope, npm-package
installation, and other OpenCode versions remain unverified.

The plugin verification runner uses asynchronous child processes with a shared
sequence budget and bounded streamed diagnostics. Deterministic mechanism
coverage checks event-loop responsiveness, large-output verdicts, timeout/process
cleanup, and concurrent edit/session reset handling. The standalone manual CLI
retains its synchronous per-command runner. This change supplies no additional
live-host evidence; the historical installation and behavior boundaries above
remain unchanged.

## Official sources

The matrix records the official documentation reviewed for each platform. Important source families include [OpenAI plugin packaging](https://developers.openai.com/plugins/build/plugins), [OpenAI public submission](https://developers.openai.com/plugins/deploy/submission), [Codex skills](https://learn.chatgpt.com/docs/build-skills), [Codex hooks](https://learn.chatgpt.com/docs/hooks), [Claude skills](https://code.claude.com/docs/en/skills), [OpenCode skills](https://opencode.ai/docs/skills), [OpenCode plugin hooks](https://opencode.ai/docs/build/plugins/server/), [OpenCode V1 plugin migration](https://opencode.ai/docs/build/plugins/migrate-v1/), [GitHub Copilot Agent Skills](https://docs.github.com/en/copilot/how-tos/copilot-on-github/customize-copilot/customize-cloud-agent/add-skills), [Cursor skills](https://cursor.com/docs/skills), [Continue rules](https://docs.continue.dev/customize/rules), and [Hermes skills](https://hermes-agent.nousresearch.com/docs/user-guide/features/skills).

When a platform behavior changes, update this page, `docs/hosts/platform-compatibility.json`, and every affected current-state surface in the same change. `npm run test:docs:capabilities` and the compatibility mechanism suite enforce the repository-side contract; they do not replace manual live-host evidence.
# Experimental predictor routing

The shared tier router supports opt-in `HARNESS_PREDICTOR_MODE=shadow|prefer`
with a local CUA-S1 provider manifest (`HARNESS_PREDICTOR_CONFIG`). Default `off`
retains existing behavior; `prefer` never lowers a tier below the deterministic
structural floor. Canonical and packaged runtime copies use the same
contract; this establishes no new live-host capability. Python, PyTorch and a
compatible local checkpoint are optional external dependencies, not npm payloads;
the explicit `npm run predictor:install` sets them up and hooks never run it.
With `transport: "resident"`, an opted-in router hook may spawn one detached
loopback-only Python server per manifest. One retained Windows + Claude Code
headless session showed the hook-spawned server outliving the host; macOS/Linux
and Codex hosts are not live-verified, and this does not change the matrix.
Hooks read the mode from the host process environment: Claude Code settings
`env` reaches hooks and every agent-run command, while a Codex started from an
ordinary terminal sees it only when set at user/OS level. Keep the mode `off`
until a Harness-trained checkpoint passes the rollout gates.
Public Skills-only artifacts do not acquire lifecycle hooks from this feature.
See [Predictor routing](../predictor/routing.md) for limits, rollback and evidence.

The editorial doc check (`skills/documentation/spec-write/scripts/doc-check.js`, F1) is reached by instruction only: Core's `SKILL.md` deep-dive line leads to `references/triage-and-tiers.md`, whose governed-doc section points to the documentation peer's [`spec-write` doc-check reference](../../skills/documentation/spec-write/references/doc-check.md), which holds the command. The check requires the `spec-write` skill. No `doc-change` step binding exists. Evidence is package and mechanism only. It adds no host enforcement, no Stop lock and no trusted document credit, and a non-empty `coverage.unsupported` marks the check as partial.

`compare-derived` (`skills/documentation/spec-write/scripts/doc-check.js`, F3) compares a caller-captured generator output with a declared derived view, byte for byte. It runs no generator and writes no files. Its evidence is package and mechanism only: the generation status is caller-reported, and the output is ordinary command evidence. It is not trusted credit, and it makes no live-host claim.

**Historical (retired E1 pilot):** credited reconciliation for F4 (Claude Code only, pilot ON) was **implemented, with mechanism and package evidence and one live field-availability capture**. While the pilot was active, credit applied to `doc-lint` and `link-check` through a registered `doc-check` run, and to an independent `quality-review` with bound path digests. The capture under `benchmarks/results/live-host/claude-325-3b-s2b/` proves field availability on Claude Code 2.1.308 for one session. It is not live-host credit; no live-host credit run existed for that capture. Deterministic mechanism tests (replay through the real hook entry points, with a CI-only qualification preloader) prove the chain. The pilot was retired under #553; this credit is not active.

**Historical (retired E1 pilot):** PR-B added a dedicated `outline-confirmation` evidence lane for Claude captures with separate B/O/D checks, a coordinator-sealed pre-dispatch handoff, pinned-inventory row binding, and an independent exact-O review. A separate sanitized capture qualified the **observed Claude Code 2.1.312 run8 profile**, recorded at main baseline `1bd0f805031c5577a6e7f72a9bc5b41618b71fc1`. This remains retained field-mapping evidence, not runtime version enforcement or an E1 qualifying cycle. OpenCode, Codex and other Claude Code versions received no outline qualification. Missing or ambiguous capture stayed unresolved and host tools remained fail-open. The outline result did not replace the aggregate B→D MUST result or the existing exact-D `quality-review` contract.

**Historical (retired E1 pilot):** W3/W6 added only the closed workflow-state operations named in [the reconciliation contract](https://github.com/dyphn1/Harness-everything/blob/3b8f1a4c4ff80578ae14bfca85fca703aa95f7bf/docs/doc-workflow-reconciliation.md#writer-policy-phase-aware): plan/start and inventory before O, one seal after the approved O review, then three ordered dispositions after worker closure and final review. The installed producer exposed only `inventory` and `seal`, which have since been removed under #553 (see below); previously, the real Pre/Post hook journal and provider validated invocation identity, phase, exact destinations, schema and transition, and `session-state-save` used that same decision so verified state-only calls did not appear as task edits or verification evidence. The outline mechanism suite exercised source and packaged paths; this is deterministic mechanism/package evidence only. No live W6 host cycle or E1 qualification is claimed.

### E1 pilot retirement and retained document controls (#553)

The E1 reconciliation pilot is retired, and its runtime modules and W6 `inventory`/`seal` CLI
(`hooks/scripts/w6-state-operations.js`) have been removed (#553). Under the retirement contract
every `HARNESS_DOC_RECONCILIATION_PILOT` value is ignored, ordinary hooks print no flag warning,
and workflow credit and Stop no longer load the E1 provider (#553); generic verification, required
bindings and Fable correlation are unchanged, and a legacy doc-only verification no longer
satisfies Stop. In-flight E1 work belongs to the previous release; after upgrading, end the old
session and open a new one to redo review/verify. Recorded journals, reports and outline artifacts
stay in place. Issues
[#325](https://github.com/dyphn1/Harness-everything/issues/325) and
[#350](https://github.com/dyphn1/Harness-everything/issues/350) remain open failure markers.

The document controls below remain available and are unchanged by this retirement. Each is
package/mechanism evidence only, grants no E1 credit and makes no live-host claim:

- `doc-check` editorial check (F1, `skills/documentation/spec-write/scripts/doc-check.js`): instruction-only,
  no `doc-change` step binding, no host enforcement and no Stop lock; a non-empty
  `coverage.unsupported` marks it partial.
- `compare-derived` (F3): byte-for-byte comparison of a caller-captured generator output with a
  declared derived view; runs no generator and writes no files. The generation status is
  caller-reported.
- `doc-check check --conflict-assessment`: full governed/legacy corpus conflict check that
  requires `--base` as an exact commit SHA; accepts recorded and structural conflicts only,
  leaves prose contradictions to independent `quality-review`, and remains refused on OpenCode.
- `doc-governance` CI guard (PR #376): on `pull_request` it extracts
  `scripts/docs-policy-check.js` from the event base and runs those bytes against the exact
  base/head SHAs, never the candidate copy; nonzero exits fail that job independently of the other
  CI jobs. Its trust-surface and decision classes are unchanged.

### Own-repository governance guard (PR #376)

On `pull_request`, a standalone `doc-governance` job extracts `scripts/docs-policy-check.js` from the event base commit and runs those bytes against the exact event base/head SHAs. Its nonzero result fails that job; `self-regression` and the other CI jobs run independently. The ordinary test suite may still run on GitHub's PR checkout SHA, which can be a synthetic merge commit; it is reported separately. The guard never falls back to the candidate copy. PR #376's reviewed base lacked the verifier; that historical bootstrap reported BOOTSTRAP_UNCHECKED without executing candidate bytes. Bases containing the guard (including main at 0ef0541c) execute the base-owned verifier. If a selected PR base lacks the guard, the wrapper retains the warning/step-summary-only bootstrap path with exit 0; this is unverified governance, not PASS. Every nonzero exit from an extracted verifier, including FAIL and BOOTSTRAP_UNCHECKED, fails the governance job. Other CI jobs run independently.

Owner U5 disposition (#381): a `REVIEW_REQUIRED` verdict (exit 2) fails the job unless the base-owned `scripts/docs-review-accept.js`, extracted from the same base commit, confirms through GitHub metadata that (1) the PR head and base are still the candidate and base the guard checked, (2) `U5` is in the PR's current labels and the latest `U5` label event is `labeled` by the repository owner, and (3) a PR comment by the repository owner opens with `## External / Independent Review (U5) — APPROVED` and names that exact pair on its `- **Reviewed final candidate SHA:** \`<full SHA>\`` and `- **Reviewed base SHA:** \`<full SHA>\`` lines. Then the job reports `REVIEW_ACCEPTED_U5` and exits 0, while the guard's own `REVIEW_REQUIRED` report is still printed. The guard compares base and candidate trees, so a review is bound to that pair: when the base advances, the same head needs a fresh owner review for the new pair, and a head-only review is never reinterpreted. A new head or base, a missing or non-owner label, a non-owner review, unreadable metadata, or a base without the evaluator leaves the job failing; `FAIL` and `BOOTSTRAP_UNCHECKED` are never accepted. The job re-runs on `labeled` and `unlabeled`, so post the review comment first and apply `U5` after it. To revoke, remove `U5`; editing or deleting the review comment alone does not re-run the job, so an earlier result stands until the next run. This remains the #381 a1 limitation: the workflow file itself is candidate-controlled on `pull_request`, and the check proves an owner disposition, not trusted guard execution.

The guard's trust surface includes every Git entry under `ci/fixtures/doc-lifecycle/scenarios/`, compared by raw Git identity (`mode`, `type`, `oid`). A regular governed-content revision with the same mode returns `PASS` as an informational `revised` entry with both Git identities; the guard does not semantically validate revised content. Deletion/rename, mode/type, policy/config or new-member registration, trust-surface/fixture, and derived-output changes still return `REVIEW_REQUIRED`. Derived changes retain their regeneration/parity evidence requirement. Ordinary ungoverned edits and new unknown documents remain allowed as `PASS`, with unknown content validation visible.

This integration lives in candidate-controlled `.github/workflows/ci.yml` and can be removed by a candidate change. The independent review found the prior fixture-oracle gap; re-review of the fixed guard at final exact SHAs is pending. No external required-status check is enabled, and no live-host evidence is established. This is package and mechanism evidence only; it does not qualify E1. E1 remains at zero qualifying cycles and owner GO is not issued.
