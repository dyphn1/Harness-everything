# Cross-platform host experience

Use these entries as scoped operating lessons. Runner flags, report ownership, stdin, sandbox limits, path rules, concurrency and quota handling live in `dispatch explain <runner>`; host integration evidence lives in the [platform capability matrix](https://github.com/dyphn1/Harness-everything/blob/main/docs/hosts/platform-capabilities.md).

## Codex

### Keep hook delivery paths separate

- **Lesson:** A successful compatibility-hook run does not establish native plugin-hook mounting. Check the hook inventory for the exact CLI profile and record which delivery path fired before attributing behavior.
- **Observed scope:** Codex CLI 0.174.0 on Darwin 25.6.0 arm64, isolated local marketplace profile; Harness 1.7.0 at `59841de059a3a1f697c2eb5ae9027a16cc07b3a1` (2026-12-05). In that profile, native plugin discovery exposed zero hooks while the packaged `UserPromptSubmit` compatibility hook created the workflow.
- **Evidence:** [Codex #590 binding trace](https://github.com/dyphn1/Harness-everything/blob/main/benchmarks/results/live-host/codex-2026-12-05-590-bindings/README.md).
- **Verification date:** 2026-12-08.
- **Status:** `current` for the observed CLI profile only; other Codex versions and native plugin mounting remain unverified.

### Diagnose managed dispatch report rejection

- **Lesson:** If managed Codex dispatch returns `REPORT_INVALID`, inspect the raw final message for a whole-message code fence or a host label before `STATUS`. The report writer accepts and strips one valid terminal host label after `STATUS`; a label before it or a surrounding fence fails raw-output admission.
- **Observed scope:** Managed Codex one-shot dispatch; Codex CLI version was not recorded and is not material to the report-write check. The current source and mechanism tests are at Harness revision `e1002479`.
- **Evidence:** [Report-writer mechanism tests](https://github.com/dyphn1/Harness-everything/blob/main/ci/team-report-write-behavior.test.js), [dispatch CLI tests](https://github.com/dyphn1/Harness-everything/blob/main/ci/team-worker-dispatch-behavior.test.js), [stage-1205 report-shape outcomes](https://github.com/dyphn1/Harness-everything/pull/617#issuecomment-7437749800), and [stage-1206 fenced-output outcome](https://github.com/dyphn1/Harness-everything/pull/643#issuecomment-7460227679). Related ledger records: E-0044 and E-0045.
- **Verification date:** 2026-12-08.
- **Status:** `current` for managed Codex dispatch at the cited Harness revision; use `dispatch explain codex` for the active report mode.

## OpenCode

### Confirm the candidate plugin loaded

- **Lesson:** Before judging a candidate plugin probe, confirm from the server log that the candidate loaded. Isolate host discovery and user state for the probe.
- **Observed scope:** OpenCode 2.4.1 on macOS 26.7.3, long-lived server; isolated candidate at Harness revision `411e5a70` (2026-11-28).
- **Evidence:** [OpenCode V2 turn-to-export trace](https://github.com/dyphn1/Harness-everything/blob/main/benchmarks/results/live-host/opencode-2026-11-28-397-turn-export/README.md) records the isolated environment and the candidate-only plugin load. Related ledger record: E-0029.
- **Verification date:** 2026-12-08.
- **Status:** `current` for that observed probe setup; re-verify on other host versions, configurations or discovery paths.

For V2 support boundaries and retained host traces, see the [platform capability matrix](https://github.com/dyphn1/Harness-everything/blob/main/docs/hosts/platform-capabilities.md). Use `dispatch explain opencode` for runner limits and invocation settings.

## agy

No additional host lesson met the public-evidence bar for this reference. See `dispatch explain agy` for runner constraints and the [platform capability matrix](https://github.com/dyphn1/Harness-everything/blob/main/docs/hosts/platform-capabilities.md) for scoped integration evidence.

## Claude Code

No additional host lesson met the public-evidence bar for this reference. Claude Code has its own operating notes and is not a dispatch profile; see the [platform capability matrix](https://github.com/dyphn1/Harness-everything/blob/main/docs/hosts/platform-capabilities.md) for Harness integration evidence.

## How entries are admitted, re-verified and removed

- Admit a lesson only with a public, reproducible observation or retained executed witness and a stated scope. Record the host or runner version, relevant OS/configuration, Harness release or revision when applicable, evidence, verification date and status.
- Mark `current` only for the observed scope. If a material version, host surface, invocation, OS or configuration changes, use `re-verify`, keep the earlier observation date, and name the missing check. A mechanism test supports a mechanism claim, not a live-host claim.
- Exclude hearsay, source-only inference about host behavior, private anecdotes and details that are unsafe to publish. Keep executable rules in runner profiles and integration evidence in the capability matrix.
- When newer evidence contradicts or replaces advice, remove it from active guidance, link the correction and retain the historical witness. Narrow entries when evidence covers different supported scopes.
- Re-verify when applying a lesson outside its witnessed version or configuration, or when the host/profile contract changes. An unrelated release does not invalidate the historical observation or require a counter or sweep.
