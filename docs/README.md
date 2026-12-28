# Harness Documentation

Every document lives in the folder of its topic. Start with the topic, then open the page you need.

These pages describe Harness as it ships. The folder `v2/` holds the newer parts: [lessons](error-learning/README.md) and the [work board](multi-agent/README.md). A goal, an observation by the author and shipped behavior are named as what they are.

```mermaid
flowchart LR
  New["New to Harness"] --> O["overview/"] --> R["routing-workflow/"]
  New --> H["hosts/"]
  R --> S["skills/"]
  R --> G["hooks-safety/"]
  R --> M["multi-agent/"]
  M --> V["verification-review/"]
  V --> E["error-learning/"]
  E --> P["predictor/"]
  P --> B["observability/"]
  Contributor["Contributing"] --> N["engineering/"] --> D["doc-governance/ and adr/"]
```

## Start here

| Need | Document |
| --- | --- |
| Install and first run | [README.md](../README.md) |
| All commands | [README.md](../README.md#commands), `harness --help` |
| What works on which host | [platform-capabilities.md](hosts/platform-capabilities.md) |
| Check the current host, worktree and tests | [sense.md](hosts/sense.md) |
| Something is broken | [troubleshooting.md](hosts/troubleshooting.md), [SUPPORT.md](../SUPPORT.md) |
| Contribute a change | [CONTRIBUTING.md](../CONTRIBUTING.md), [AGENTS.md](../AGENTS.md) |
| Verify a claim | [VERIFICATION.md](../VERIFICATION.md) |

## Topics

Each topic has a `README.md` for how it works today, its limits and its open work, and a `history.md` for what was tried and why it changed. The `README.md` lists the other documents of the topic.

| Topic | What it covers | |
| --- | --- | --- |
| [overview](overview/README.md) | Why Harness exists, its principles and architecture, and the open questions | [history](overview/history.md) |
| [state-loop](state-loop/README.md) | How an agent keeps its place: Status, session state, hand-off | [history](state-loop/history.md) |
| [routing-workflow](routing-workflow/README.md) | Tier, workflow, steps and bindings | [history](routing-workflow/history.md) |
| [skills](skills/README.md) | The catalog, writing rules and shared names | [history](skills/history.md) |
| [hooks-safety](hooks-safety/README.md) | Reminders at the action, and the few real stops | [history](hooks-safety/history.md) |
| [verification-review](verification-review/README.md) | What counts as done, and how work is reviewed | [history](verification-review/history.md) |
| [error-learning](error-learning/README.md) | The error ledger, lessons and how they return | [history](error-learning/history.md) |
| [predictor](predictor/README.md) | The small local model that supports the router | [history](predictor/history.md) |
| [multi-agent](multi-agent/README.md) | Roles, cards, dispatch and reports | [history](multi-agent/history.md) |
| [hosts](hosts/README.md) | What works on Claude Code, Codex, Antigravity, OpenCode and others | [history](hosts/history.md) |
| [evaluation](evaluation/README.md) | How to tell whether Harness helps | [history](evaluation/history.md) |
| [observability](observability/README.md) | Tokens, cost and skill use | [history](observability/history.md) |
| [engineering](engineering/README.md) | Tests, supported systems and releases | [history](engineering/history.md) |
| [doc-governance](doc-governance/README.md) | How documents and decision records are kept | [history](doc-governance/history.md) |

Decision records are in [adr/](adr/), with their status in the [governed index](doc-governance/governed-index.md). [Topic boundaries](overview/boundaries.md) says which topic owns what and lists the open questions.

[`roles/`](roles/) and [`path-rules/`](path-rules/) are source files for `npm run host-rules:sync`, not reader documents.
