# Codex #590 binding trace

Codex CLI `0.174.0` ran on Darwin `25.6.0 arm64` against Harness `1.7.0` from checkout `59841de059a3a1f697c2eb5ae9027a16cc07b3a1`. Codex installed the local marketplace package into an isolated profile. The installed package matched the checkout byte for byte. The [sanitized trace](trace.sanitized.jsonl) records the checks and the order of the live shell calls.

| Check | Evidence | Result |
|---|---|---|
| Native plugin discovery | Codex app-server plugin and hook inventories | Plugin enabled with 28 skills. The native plugin exposed zero hooks in this CLI profile. |
| Compatibility hook delivery | Real Codex CLI thread and correlated workflow state | The packaged `UserPromptSubmit` compatibility hook created a Tier 2 `iterative-single` workflow. The probe used the CLI's invocation-only hook trust override in the isolated profile. |
| Binding resolution | Authenticated Codex tool completions and installed controller output | An early pass exited 2. Codex read and recorded the bundled `verify-before-claim` skill and the Core `review-guidance` reference from the package, despite a same-named workspace decoy for the bundled skill. The absent optional binding remained visible and was marked `not-needed`. |
| Step activation | Authenticated Codex tool completions, real paths, and SHA-256 receipts | `verification-loop` appeared after the first step passed. Codex read it, checked all three file paths and hashes, and passed the second step. No active step remained. |

A disconnected CLI control and a shell-script replay against a copy of its correlated state corroborated the binding mechanism. The OpenAI package check and both #590 binding suites passed, including 15 binding tests.

The authenticated CLI exited 0 and produced a final message. The result is corroborated by completed shell calls and persisted state. A later unsupported controller `status` command exited 2. A direct read of the persisted file showed all four obligations at `pass`, with the overall workflow state still `running`. Persisted hook trust, native hook delivery, and other hosts or versions remain unverified.
