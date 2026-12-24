# Observability

Measure results first: tokens in, tokens out, money spent and phases completed. How often a skill runs only describes the process. It does not show value.

The decision to keep, replace or remove a skill weighs several models together. When a model does better without a skill, that skill becomes a candidate for removal.

## How it works today

| Document | Read it for |
| --- | --- |
| [telemetry.md](telemetry.md) | Local events, privacy limits and timing |
| [usage-console.md](usage-console.md) | Tokens, cost and skill use across agents and machines |
| [usage-console-ui.md](usage-console-ui.md) | The offline dashboard and its data |

`npm run usage:console` starts the local console. `npm run usage:browser` opens it in a browser and tries to start a pinned release of AgentsView for browsing sessions; the console still works without it.

Telemetry stays on the machine and stores no prompts, code or paths.

## Known limits

- **Fix in V1:** Cost per [completed phase](../state-loop/README.md#what-counts-as-one-completed-phase) is unknown; see [evaluation](../evaluation/README.md#known-limits).
- **Accepted:** Tokens and cost are read in an external tool, [token-monitor](https://github.com/Javis603/token-monitor). It has no skill statistics, so those come from the local records of Harness. The integration with `codeburn` stays as it is, and the AgentsView plan ([#678](https://github.com/dyphn1/Harness-everything/issues/678) to [#681](https://github.com/dyphn1/Harness-everything/issues/681)) stops.

What was tried before is in [history.md](history.md).

## Open work

| Issue | Subject |
| --- | --- |
| [#681](https://github.com/dyphn1/Harness-everything/issues/681) | feat(ui): visualize System One training cycles and operational calendar |
| [#680](https://github.com/dyphn1/Harness-everything/issues/680) | feat(ui): expose approved Harness scripts through a bounded local action runner |
| [#679](https://github.com/dyphn1/Harness-everything/issues/679) | feat(ui): integrate validated usage, skill and MCP summaries into the AgentsView console |
| [#678](https://github.com/dyphn1/Harness-everything/issues/678) | feat(ui): AgentsView integration architecture and local-first console shell |
| [#676](https://github.com/dyphn1/Harness-everything/issues/676) | feat(console): cross-agent usage console built on codeburn, with Harness scripts and training actions |
| [#672](https://github.com/dyphn1/Harness-everything/issues/672) | fix(codex): Harness Status block is rendered on almost every reply instead of once per phase |
| [#598](https://github.com/dyphn1/Harness-everything/issues/598) | feat(observations): recover Skill evidence from host sessions without relying on agent self-report |
| [#83](https://github.com/dyphn1/Harness-everything/issues/83) | [Telemetry] add cross-agent skill execution observability and metrics |
