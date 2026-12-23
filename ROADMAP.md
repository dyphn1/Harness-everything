# Harness Public Roadmap & Research Positioning

This roadmap organizes Harness capabilities by current maturity level.

> [!NOTE]
> **Single source of truth:** Open [GitHub Issues](https://github.com/dyphn1/Harness-everything/issues) are the authoritative tracking system for all active and planned work. This document intentionally introduces no parallel tracker and makes no committed delivery dates or timelines.
>
> **Evidence boundary:** Passing mechanism tests and bounded live-host traces confirm that hooks, adapters, or packages load and fire; they do **not** establish behavioral effectiveness (which requires paired baseline-vs.-treatment evidence in [benchmarks/README.md](benchmarks/README.md)). See [docs/hosts/platform-capabilities.md](docs/hosts/platform-capabilities.md) for current platform status.

```mermaid
flowchart LR
  Exp["Research / Experimental<br/>(prototypes & learning loops)"] --> Part["Partial / In Development<br/>(active issues & bounded host traces)"]
  Part --> Stab["Stable / Delivered<br/>(CI-gated & released)"]
```

## Stable / Delivered

Capabilities that are implemented, CI-gated, and shipped in the repository:

| Area | What is delivered | Reference |
| --- | --- | --- |
| **Agent Skills** | Canonical top-level skills with routing evals (`waza` format), token budgets, and collision checks | [AGENTS.md](AGENTS.md) |
| **Runtime Hooks & Verification** | Lifecycle hooks, action/scope guards, workflow contract, and objective verification boundaries | [docs/routing-workflow/workflow-runtime.md](docs/routing-workflow/workflow-runtime.md) |
| **Release Supply Chain** | Automated SemVer releases (`semantic-release`), OIDC provenance, and CycloneDX SBOM generation | [RELEASING.md](RELEASING.md) |
| **Cross-OS CI** | Multi-OS matrix (Ubuntu, Windows, macOS) on Node 24 plus Node 22 minimum-runtime floor checks | [docs/engineering/repository-contract.md](docs/engineering/repository-contract.md) |

## Partial / In Development

Active workstreams tracked in GitHub Issues with partial implementation or bounded evidence:

| Workstream | Issue(s) | Current state |
| --- | --- | --- |
| **Cross-Platform Live-Host Evidence** | [#82](https://github.com/dyphn1/Harness-everything/issues/82), [#514](https://github.com/dyphn1/Harness-everything/issues/514), [#453](https://github.com/dyphn1/Harness-everything/issues/453), [#122](https://github.com/dyphn1/Harness-everything/issues/122) | Mechanism-tested across surfaces; bounded live-host traces exist for Codex, AGY, and OpenCode V2, with remaining host/OS/scope gaps tracked in [docs/hosts/platform-capabilities.md](docs/hosts/platform-capabilities.md) |
| **ChatGPT Plugin Directory Distribution** | [#75](https://github.com/dyphn1/Harness-everything/issues/75) | Public Skills-only submission prepared under `submission/openai/`; directory approval and distribution remain pending |
| **Behavioral & Telemetry Evidence** | [#71](https://github.com/dyphn1/Harness-everything/issues/71), [#83](https://github.com/dyphn1/Harness-everything/issues/83), [#578](https://github.com/dyphn1/Harness-everything/issues/578) | Benchmark SOP, fixtures, and local observation store exist; paired baseline-vs.-treatment behavioral evidence is not yet recorded |
| **Repository Professionalization & Public Readiness** | [#591](https://github.com/dyphn1/Harness-everything/issues/591) | Documentation portal, public roadmap, and contributor/operator onboarding surfaces under active refinement |
| **Document Governance** | [#325](https://github.com/dyphn1/Harness-everything/issues/325) | Lifecycle metadata, T1–T3 tiers, and generated index are merged; remaining workflow-reconciliation and drift checks are tracked in [docs/doc-governance/document-lifecycle.md](docs/doc-governance/document-lifecycle.md) |
| **Whole-Project Architecture Review** | [#552](https://github.com/dyphn1/Harness-everything/issues/552) | Ongoing review of component boundaries, routing, and runtime contracts |

## Research / Experimental

Exploratory research directions and local-first prototypes; interfaces and behavior may change without notice:

| Direction | Scope & positioning | Reference |
| --- | --- | --- |
| **Predictor** | Local-only turn observation, labeling, adjudication, and CUA-S1 classifier training loops for routing/intent/validity | [docs/predictor/cycle.md](docs/predictor/cycle.md) |
| **Experience-Driven Learning** | Error-ledger and reflection mechanisms for capturing session lessons without rigid retry locks | [docs/error-learning/reflection.md](docs/error-learning/reflection.md) |
| **Dynamic Workflows** | Composable requirement steps and dependency-ready stage routing beyond static checklists | [docs/routing-workflow/workflow-runtime.md](docs/routing-workflow/workflow-runtime.md) |
| **Semantic Retrieval** | Improved skill and reference selection beyond keyword routing signals | [docs/routing-workflow/routing.md](docs/routing-workflow/routing.md) |
| **Harness2** | Next-generation architectural exploration building on lessons from the current behavior layer | [docs/overview/architecture.md](docs/overview/architecture.md) |
