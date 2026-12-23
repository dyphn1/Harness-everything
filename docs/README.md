# Harness Documentation

Every document lives in the folder of its topic. Start with the topic, then open the page you need.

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
| What works on which host | [platform-capabilities.md](hosts/platform-capabilities.md) |
| Something is broken | [troubleshooting.md](hosts/troubleshooting.md), [SUPPORT.md](../SUPPORT.md) |
| Contribute a change | [CONTRIBUTING.md](../CONTRIBUTING.md), [AGENTS.md](../AGENTS.md) |
| Verify a claim | [VERIFICATION.md](../VERIFICATION.md) |

## Topics

| Topic | Document | What it covers |
| --- | --- | --- |
| **overview** | [philosophy.md](overview/philosophy.md) | Design principles and `MUST` / `SHOULD` / `MAY` contract strength |
| | [architecture.md](overview/architecture.md) | Runtime components, hooks and skill routing |
| | [ROADMAP.md](../ROADMAP.md), [PRIVACY.md](../PRIVACY.md), [SECURITY.md](../SECURITY.md) | Direction, data handling, vulnerability reporting |
| **routing-workflow** | [routing.md](routing-workflow/routing.md) | Tier selection, routing signals and the turn label line |
| | [workflow-runtime.md](routing-workflow/workflow-runtime.md) | Requirement steps, bindings, status and isolation |
| **skills** | [skill-mesh.md](skills/skill-mesh.md) | How skills and runtime checks are composed |
| | [catalog/](skills/catalog/) | One page per skill |
| | [naming-table.md](skills/naming-table.md), [naming-rollout-plan.md](skills/naming-rollout-plan.md) | Shared names and how the rename was rolled out |
| **hooks-safety** | [enforcement-locks.md](hooks-safety/enforcement-locks.md) | Active safety boundaries and retired locks |
| **verification-review** | [contract-integrity.md](verification-review/contract-integrity.md) | Workflow and skill contract checks |
| | [verifier-boundaries.md](verification-review/verifier-boundaries.md), [security-audit.md](verification-review/security-audit.md) | Path containment, exact execution evidence, and their threat model |
| **error-learning** | [reflection.md](error-learning/reflection.md) | Session state, reassessment and durable lessons |
| | [handling/](error-learning/handling/README.md) | The error-handling map |
| **predictor** | [cycle.md](predictor/cycle.md) | Monthly runbook; start here |
| | [routing.md](predictor/routing.md), [intent.md](predictor/intent.md) | Model integration and the intent catalog |
| | [observations.md](predictor/observations.md), [corpus.md](predictor/corpus.md) | Local observation store and the holdout corpus |
| | [training.md](predictor/training.md), [dense-training.md](predictor/dense-training.md) | Training stages and dense-scorer data rules |
| | [suggestion-gates.md](predictor/suggestion-gates.md), [intent-gates.md](predictor/intent-gates.md) | Promotion gates |
| **multi-agent** | [multi-agent-roles.md](multi-agent/multi-agent-roles.md) | Coordinator, advisor, tester, worker, reviewer and monitor rules |
| **hosts** | [README.md](hosts/README.md) | What each host reads from this repository, and per-host notes |
| | [platform-compatibility.json](hosts/platform-compatibility.json) | Machine-readable capability matrix |
| | [openai-plugin.md](hosts/openai-plugin.md), [codex-action-gate.md](hosts/codex-action-gate.md) | Codex package, public submission and action gate |
| | [claude-plugin-certification.md](hosts/claude-plugin-certification.md) | Claude Code plugin certification boundary |
| **evaluation** | [BENCHMARK_SOP.md](../BENCHMARK_SOP.md), [benchmarks/README.md](../benchmarks/README.md) | Paired benchmarks and recorded results |
| **observability** | [telemetry.md](observability/telemetry.md) | Local telemetry policy |
| | [usage-console.md](observability/usage-console.md), [usage-console-ui.md](observability/usage-console-ui.md) | Usage reporting across agents |
| **engineering** | [repository-contract.md](engineering/repository-contract.md) | Generated runtime, workflow and gate summary |
| | [release-evidence.md](engineering/release-evidence.md), [RELEASING.md](../RELEASING.md) | Release process and observations |
| **doc-governance** | [document-lifecycle.md](doc-governance/document-lifecycle.md) | Governance tiers, placement and lifecycle checks |
| | [governed-index.md](doc-governance/governed-index.md), [adr/](adr/) | Governed documents and decision records |
| | [doc-evidence-boundary.md](doc-governance/doc-evidence-boundary.md), [doc-evidence-baseline-binding.md](doc-governance/doc-evidence-baseline-binding.md) | Evidence read boundary and baseline binding |
| | [doc-provider-suggestions.md](doc-governance/doc-provider-suggestions.md) | Contract of the advisory provider suggestions |

`roles/` and `path-rules/` are source files for `npm run host-rules:sync`, not reader documents. Planned pages, gaps and open questions are in the [V1 documentation outline](v1-docs-outline.md).
