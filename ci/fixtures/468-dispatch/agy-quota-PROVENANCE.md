# agy exit-3 quota fixture provenance (I544)

The three existing `agy-quota-*` files are sanitized copies of the live captures in
`.w/capture/`, recorded 2026-11-26 on macOS with `agy` 1.5.18. The identifier
and reset duration are redacted; the advice text is retained as captured.

| Fixture | Source | Live-backed part | Fixture part |
| --- | --- | --- | --- |
| `agy-quota-direct-third-party.stderr` | `.w/capture/direct.sanitized.stderr` | Fresh readiness-equivalent call, quota already exhausted before start: **normal exit 3**, no signal, stdout 0 bytes, exactly these two stderr lines, no report created (2026-11-26 22:52). | Managed readiness wrapper in `ci/team-worker-dispatch-behavior.test.js`. |
| `agy-quota-direct-individual.stderr` | `.w/capture/direct-gemini.sanitized.stderr` | Direct `gemini-4-neon-medium` call, individual pool exhausted: **normal exit 3**, no signal, stdout 0 bytes, exactly these two stderr lines, no report (2026-11-26 23:4x). | C8 execution wrapper in `ci/team-worker-dispatch-behavior.test.js`. |
| `agy-quota-exec-individual.log` | `.w/capture/exec-individual.sanitized.log` | Managed C8 execution log framing from PR #547 code, `gemini-4-neon-medium`, individual pool: the retained result was **15 RUN_FAILED** (nonzero exit, stderr, no report). | The child exit status is **not** carried by the log. The execution fixture uses this live stderr shape plus a **fixture exit status of 3**. |
| `agy-quota-exec-individual-truncated.stderr` | 2026-12-04 #544 witness comment (the retained attempt directory is not present in this worktree) | The comment records the exact stderr error line, `90h2m2s` reset duration, literal truncation suffix, and an abbreviated `AGY_ERROR` envelope ending in `...`; it records **15 RUN_FAILED**, but not the child exit status, stdout, signal, or full JSON. | Derived execution fixture with **fixture exit status 3**, no signal, empty stdout, and no report. The `AGY_ERROR` JSON is reconstructed from the abbreviated witness plus the existing valid Individual envelope shape: `short_error` carries the observed reset text; `status`, numeric `error_code`, `code_kind`, and `retryable` retain the existing discriminator values/types; `error_id` is redacted. |

## 2026-12-06 live-backed suffixed pair

`agy-quota-direct-third-party-truncated.stderr` is the sanitized stderr of a
direct `agy` 1.5.25 call on macOS (`claude-opus-5-5-high`, `--sandbox --mode
accept-edits`) on 2026-12-06, recorded in the #544 comment of that day. Only
`error_id` is redacted; the reset duration and the
`(response may be truncated)` suffix are kept as observed.

| Part | Status |
| --- | --- |
| Child exit | Live: **normal exit 3**, no signal |
| stderr | Live: exactly these two lines |
| Report | Live: none created; quota ran out mid-run after the task's own design file was written |
| stdout | Live run had 283 bytes of progress lines. Their text was not retained, so the test uses a short stand-in progress text |
| Managed C8 wrapper | Fixture: the same live pair replayed through managed execution in `ci/team-worker-dispatch-behavior.test.js` |

This makes the suffixed pair with a normal exit 3 live-backed for the
Third-party pool. The Individual suffixed fixture above stays derived.

## Exit-status boundary

Only the direct calls above (the two from 2026-11-26 and the 2026-12-06
suffixed call) establish a live normal exit 3. The managed
readiness and managed execution rows are derived from those live stderr shapes
with a fixture exit status. The managed execution fixture is labelled as
derived until a fresh managed result preserves its original exit status; the
captured 15 RUN_FAILED result is not retroactively reclassified as exit 3.
The 2026-12-04 suffixed fixture follows the same boundary: the exact stderr
wording is issue-comment evidence, while the execution envelope fields not
shown before `...` and the fixture child exit/stream values are reconstructed.

The 2026-11-26 agy 1.5.18 report in #544 of a Third-party quota pair with
**exit 0** has not been reproduced; the 2026-12-06 mid-run attempt exited 3. Exit 0 without a
report stays `16 REPORT_INVALID`, and a mechanism test keeps it that way.
