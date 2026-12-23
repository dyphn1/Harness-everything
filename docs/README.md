# Harness Documentation

Role- and task-oriented navigation portal for Harness. Each section links to the existing canonical documents without duplicating their content.

```mermaid
flowchart LR
  Start["New to Harness"] --> GS["Getting Started"]
  GS --> UG["User Guide & Workflows"]
  UG --> Arch["Architecture & Philosophy"]
  UG --> Trust["Trust, Security & Evidence"]
  Contrib["Contributing or Operating"] --> Dev["Development & Governance"]
  Research["Exploring Experimental Work"] --> Res["Research & Experimental"]
```

## Getting Started

| Topic | Document | What it covers |
| --- | --- | --- |
| Overview & installation | [README.md](../README.md) | Problem statement, quick start, and install paths |
| Platform capability matrix | [platform-capabilities.md](platform-capabilities.md) | Supported hosts, install scopes, and live-host evidence boundaries |
| Machine-readable matrix | [platform-compatibility.json](platform-compatibility.json) | Structured host capability and verification statuses |
| Troubleshooting | [troubleshooting.md](troubleshooting.md) | Common setup, hook, and host-surface diagnostics |
| Support & issue reporting | [SUPPORT.md](../SUPPORT.md) | Where to report issues and what diagnostics to include |

## User Guide & Workflows

| Topic | Document | What it covers |
| --- | --- | --- |
| Routing | [routing.md](routing.md) | Keyword routing signals, tier selection, and turn label line |
| Workflow runtime | [workflow-runtime.md](workflow-runtime.md) | Ordered requirement steps, bindings, and isolation rules |
| Multi-agent roles | [multi-agent-roles.md](multi-agent-roles.md) | Coordinator, advisor, tester, worker, reviewer and monitor rules for dispatched work |
| Host notes | [hosts/README.md](hosts/README.md) | What each agent host reads from this repo and its known issues |
| Audit | [audit.md](audit.md) | Self-audit checks and hook mechanism verification |
| Enforcement & locks | [enforcement-locks.md](enforcement-locks.md) | Active permission/safety boundaries and retired lock behavior |
| Contract integrity | [contract-integrity.md](contract-integrity.md) | Workflow and skill contract verification |
| OpenAI / Codex plugin | [openai-plugin.md](openai-plugin.md) | Local `.codex-plugin` setup vs. public Skills-only submission |
| Codex action gate | [codex-action-gate.md](codex-action-gate.md) | Codex-specific action-gate rules and deferred PR metadata policy |

## Architecture & Philosophy

| Topic | Document | What it covers |
| --- | --- | --- |
| Philosophy | [philosophy.md](philosophy.md) | Minimal-rails design and `MUST` / `SHOULD` / `MAY` contract strength |
| Architecture | [architecture.md](architecture.md) | Core runtime components, hooks, and skill routing architecture |
| Mechanism-first skill mesh | [mechanism-first-skill-mesh.md](mechanism-first-skill-mesh.md) | Mechanism-first composition of skills and runtime checks |
| Reflection | [reflection.md](reflection.md) | Agent-initiated reassessment and approach-reassess design |
| V1 documentation outline (draft) | [v1-docs-outline.md](v1-docs-outline.md) | Planned topic folders, gaps, open questions, and the issues each topic absorbs |
| Shared naming table (proposal) | [naming-table.md](naming-table.md) | Current and proposed names for skills, agents, hooks, scripts and tests, shared by V1 and V2 |
| Naming rollout plan (proposal) | [naming-rollout-plan.md](naming-rollout-plan.md) | Scope, batches, checks and undo for the shared rename |
| Architecture Decision Records | [adr/](adr/) | Accepted, proposed, and superseded ADRs |

## Trust, Security & Evidence

| Topic | Document | What it covers |
| --- | --- | --- |
| Security policy | [SECURITY.md](../SECURITY.md) | Vulnerability reporting and hook security scope |
| Security audit | [security-audit.md](security-audit.md) | Repository security review notes and boundaries |
| Privacy notice | [PRIVACY.md](../PRIVACY.md) | Data handling, local-only state, and observation opt-out |
| Telemetry | [telemetry.md](telemetry.md) | Telemetry policy and local observation boundaries |
| Usage console | [usage-console.md](usage-console.md) | Cross-agent model, skill/MCP and task usage from codeburn plus a session scan, phased plan |
| Usage console UI | [usage-console-ui.md](usage-console-ui.md) | Offline dashboard, summary data contract and Stitch design brief for the usage console |
| System One observations | [system-one-observations.md](system-one-observations.md) | Local turn observation schema and redaction rules |
| Benchmarks | [benchmarks/README.md](../benchmarks/README.md) | Paired behavioral benchmark status and recording workflow |
| Release evidence | [release-evidence.md](release-evidence.md) | Observed npm/GitHub release verification ledger |
| Verifier boundaries | [verifier-boundaries.md](verifier-boundaries.md) | Path containment and exact execution evidence contracts |

## Development & Governance

| Topic | Document | What it covers |
| --- | --- | --- |
| Contributing | [CONTRIBUTING.md](../CONTRIBUTING.md) | Local dev setup, quality gates, and PR expectations |
| Agent operating guide | [AGENTS.md](../AGENTS.md) | Repository layout, change rules, and verification commands |
| Repository contract | [repository-contract.md](repository-contract.md) | Generated Node runtime, workflow, and gate summary |
| Document lifecycle | [document-lifecycle.md](document-lifecycle.md) | Governance tiers, placement rules, and lifecycle checks |
| Governed document index | [governed-index.md](governed-index.md) | Active governed documents and ADR status index |
| Document-evidence boundary | [doc-evidence-boundary.md](doc-evidence-boundary.md) | Read-boundary enforcement for document evidence |

## Research & Experimental

| Topic | Document | What it covers |
| --- | --- | --- |
| System One cycle | [system-one-cycle.md](system-one-cycle.md) | Monthly local observation, labeling, training, and publish runbook |
| System One routing | [system-one-routing.md](system-one-routing.md) | Experimental routing model integration and output contract |
| System One observations | [system-one-observations.md](system-one-observations.md) | Local observation store used by the training cycle |
| System One training | [system-one-training.md](system-one-training.md) | Classifier training stages and evaluation setup |
| System One corpus | [system-one-corpus.md](system-one-corpus.md) | Corpus construction and holdout structure |
| System One intent | [system-one-intent.md](system-one-intent.md) | Intent classification taxonomy and gating |
| Public roadmap | [ROADMAP.md](../ROADMAP.md) | Maturity tiers and linked GitHub Issues |
