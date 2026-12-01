# OpenCode V2 steering fix on Linux for #450

| Field | Observed value |
| --- | --- |
| Host | OpenCode 2.4.1, official Linux x64 release, long-lived server |
| OS | Debian GNU/Linux 13.7, x86_64, kernel 6.18.64 |
| Node | 24.22.3 |
| Candidate | Branch based on `970f1684`. Tested `opencode-plugin/index.mjs` SHA-256 `bdcf699b759e9fd51defd0a9501c67da1cadb528fae4909df5fe6b097f93d10d`. |
| Scope | Project plugin, disposable Git workspace, profile and Harness store |

The workspace loaded the candidate from `.opencode/plugins/harness-enforcement.js` alongside the key-only steering probe. The server ran as `opencode serve --hostname 127.0.0.1 --port <port>`. Three `opencode --server <address> run --model fixture/fixture --format json` calls drove one session. B and C used the session ID obtained from A.

The fixture was a loopback OpenAI-compatible endpoint that returned a shell tool call to run `sleep 12` for A, then text with a valid label for the shared result and for C. B was submitted while the OpenCode shell tool was running. The host handled scheduling, inbox promotion, tool execution, lifecycle events and plugin calls. The fixture supplied deterministic model output.

| Scenario | Host events | Observation |
| --- | --- | --- |
| A then steering B | The two prompt IDs matched their respective inbox deliveries inside one execution, followed by one success | Two rows with `final-message-unavailable` and no label |
| Sequential C | A new start, C inbox delivery and success | One row with a valid label |

The [sanitized lifecycle](lifecycle.sanitized.jsonl) includes relative times, pseudonymous IDs, event keys and durable sequence numbers. The [observation excerpt](observations.sanitized.json) preserves the three dispositions. The earlier [macOS trace](../opencode-2026-11-28-450-steering-trace/README.md) is the pre-fix witness. Replayed completions, interruption, reset and workspace controls are covered by deterministic tests.
