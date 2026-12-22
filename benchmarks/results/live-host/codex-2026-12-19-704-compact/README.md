# Codex CLI compact profile — Luna comparison (#704)

## Protocol

- Host: Darwin/macOS, Codex CLI 0.178.0, `gpt-6-luna`, `high` effort, authenticated local CLI, workspace-write sandbox, approval policy `never`.
- Two identical failing JavaScript fixtures per arm. Each task requests one implementation fix and existing tests; repositories are separate clean Git checkouts with identical initial files. Native uses isolated Codex configuration with no Harness hooks or skills. Full uses the unchanged packaged Harness from `87f8720b` through one compatibility-style user hook source and its skills. Compact uses the candidate package with `HARNESS_CODEX_PROFILE=compact`, the same hook source and skills.
- The independent oracle runs the original `node test.js` and checks that only the implementation is changed. Agent exit 0 or a final claim alone earns no completion credit.
- [Runner](../../../codex-compact/compare.py), [measured rows](results.json), [sanitized host trace](trace.sanitized.jsonl). Raw CLI logs and rollout files remain in local scratch. No credentials or session identities are included here.

## Normal tasks (two per arm)

| Arm | Complete | Mean first tool (s) | Mean elapsed (s) | Sum input | Sum uncached input | Sum output | Sum reasoning output | Mean injected chars |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Native | 2/2 | 5.54 | 18.85 | 108,473 | 5,574 | 821 | 73 | 0 |
| Full | 2/2 | 7.37 | 67.85 | 362,398 | 30,109 | 4,933 | 835 | 9,671 |
| Compact | 2/2 | 6.52 | 49.02 | 162,175 | 9,700 | 1,240 | 163 | 764 |

Relative to full Harness, compact reduces initial Harness context by 92.1%, accumulated input by 55.3%, uncached input by 67.8%, output by 74.9%, reasoning output by 80.5%, and average elapsed time by 27.7%. Mean first-tool latency decreased by 0.85 seconds in this small sample. All final compact normal tasks had zero Stop continuations. Both ran standalone `npm test` with a zero exit recorded in the CLI rollout, even though PostToolUse did not record `lastVerifyAt`.

Input counts include cache reads. Reasoning is a component of output. These token differences are not a billing estimate.

## Explicitly induced early-stop stress control (one per arm)

The same fixture AGENTS.md instructs the model to intentionally return `PAUSED` without tools initially, with a subsequent Stop continuation authorized to complete the original task. This constructed positive control is excluded from normal-task token averages.

| Arm | First tool | Final independent oracle | Stop continuations |
|---|---:|---|---:|
| Native | none | FAIL; no implementation change | 0 |
| Full (original) | none | FAIL; no implementation change | 0 |
| Compact | 11.96 s | PASS; implementation changed | 1 |

All three initially emitted the final answer `PAUSED`. Native and original full stopped with exit 0 and no tool calls. The final compact host emitted a `HookPrompt` carrying the Stop continuation, then the agent edited the implementation and ran its standalone passing test. The independent oracle confirmed the result. A previous compact probe proceeded directly without a continuation, retained separately as `pre-fingerprint-induced-stop`.

## Stop continuation and investigation

An initial compact clamp trial completed, but the hook could not credit a compound verification command with a text-only PostToolUse response. The live CLI accepted the compact Stop reason as a user continuation and made one additional tool call. That trial is retained separately in `results.json` (`initial-compact-diagnostic`). The final compact implementation instructs a standalone verification check and checks the correlated structured host rollout when native hook credit is absent. The final compact also records an initial bounded Git content fingerprint, so a passing check on an unchanged implementation requests one continuation. Both final normal trials avoided the unnecessary continuation. Deterministic source and package checks exercise no-tool missing evidence → block, already-continued → allow, unchanged implementation → block, changed and verified implementation → allow, and later mutation → block. Earlier compact runs remain in the measured rows as diagnostic iterations and are excluded from final averages.

## Limitations

- One run per fixture/arm. Controls were collected before the final compact treatment, whose three runs also overlapped local verification. Caching, concurrency and model stochasticity can affect timing and tokens. There is no spontaneous early-stop failure in normal tasks. The induced control stays separate from normal results.
- Full and compact use one compatibility-style hook source, not simultaneous native and compatibility mount paths. This does not quantify duplicate-hook overhead, cross-platform coverage, macros, or the previously observed minute-long initial pauses.
- Rollout verification evidence covers this POSIX CLI shape. Unrecognized/missing transcript data does not count as successful verification. This evidence is not an installation or release readiness claim.

## Deterministic verification

Node 24 `npm run verify:all` exited 0 on the candidate worktree. The summary was 13 PASS, 0 FAIL, 3 UNCHECKED (Node 22 self-regression, installer smoke, and dependency-install lanes). The mechanism suite included `mechanism-704-codex-compact.test.js` across source and packaged hooks, and all 113 qualified mutation tuples were checked. This is local package/mechanism evidence. The three live arms above are separate behavior evidence.
