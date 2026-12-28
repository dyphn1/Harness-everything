# Provider usage observations

A read-only macOS sample for [#800](https://github.com/dyphn1/Harness-everything/issues/800) collected on 2026-12-28. Dates use UTC+8. Counts are raw token fields in local Harness-everything records. Sample windows differ by host.

| Host | Dates in sample | Units | Input field | Cache read | Cache write | Output |
|---|---|---:|---:|---:|---:|---:|
| Claude Code | Nov 22–Dec 28 | 12,161 distinct assistant messages | 24,588 | 3,625,235,742 | 27,057,916 | 8,605,289 |
| Antigravity CLI | Nov 26–Dec 28 | 880 planner responses with project tool calls | 11,836,904 | 88,636,826 | unavailable | 1,762,299 |
| OpenCode | Aug 27–Oct 19 | 1,575 assistant messages | 6,925,445 | 124,319,070 | 0 | 421,733 |
| Codex | Dec 28 log folder | 11 sessions with usage | 9,743,763 | 9,450,292 | unavailable | 28,860 |

- Claude Code project JSONL assistant message.usage has input_tokens, cache_read_input_tokens, cache_creation_input_tokens and output_tokens. Deduplicating 23,686 rows by message ID gives 12,161. The first usage row per ID is used. Opus 5.5 accounts for 8,870 and Opus 5.6 for 3,284. Cache reads positive on 12,156.
- Antigravity CLI system-generated transcript JSONL PLANNER_RESPONSE exposes input_tokens, cache_read_tokens and output_tokens. Sample requires positive input and exact project path in tool_calls. This excludes text-only turns and relative paths. Gemini 4 Neon Medium accounts for 506, Hydrogen High for 281. Cache reads positive on 809, larger than input on 772. No cache_write_tokens field in these rows.
- OpenCode SQLite message.data tokens.input, tokens.cache.read, tokens.cache.write and tokens.output joined to session.directory. The four sums match the session counters independently across 28 sessions. GLM 5.3 Flash Free accounts for 1,017 and DeepSeek V4.1 Flash Free for 419. Cache reads positive on 1,517. Zero writes describe this sample only.
- Codex rollout JSONL token_count payload.info.total_token_usage at last available event per session. cached_input_tokens is within input_tokens, leaving 293,471 uncached. All 11 sessions show at least two five-hour primary rate limit readings. This snapshot includes concurrent work and live sessions. Concurrent requests may contribute to the same account-level delta.
- Claude and Antigravity sampled rows show no top-level quota or rate_limits fields. OpenCode message counters provide no quota readings. Output of 10 tokens or fewer occurred in 7 Claude messages and 11 OpenCode messages. There is no matching quota observation for those messages.

## What the providers document

- Claude API cache entries last five minutes by default. An optional one-hour duration is available. A change before a cache breakpoint can prevent a hit. The session records show token counts but lack the configured lifetime. [Claude prompt caching](https://platform.claude.com/docs/en/build-with-claude/prompt-caching)
- OpenAI API cache reuse depends on a matching prefix and the model's retention policy. API rates alone cannot establish a Codex subscription quota delta. [OpenAI prompt caching](https://developers.openai.com/api/docs/guides/prompt-caching)
- Antigravity CLI exposes model quotas through /usage. The sampled responses lack quota readings and a documented cache lifetime. [Antigravity usage](https://antigravity.google/docs/cli/commands/usage/)
- OpenCode can use multiple providers. Check the selected provider and model before applying a cache policy. [OpenCode models](https://opencode.ai/docs/models)

## Next measurement

For each provider and model, repeat the same small task in pairs with and without controller calls, alternating order. Keep the account idle outside each run. Record the plan, cache state, request count, token fields, elapsed time and quota before and after. Exclude quota resets. Keep missing fields explicit. Short outputs and rounded quota readings require repeated runs before comparing the two arms.

This sample contains no controlled pairs. It leaves the effect of bookkeeping on quota open.
