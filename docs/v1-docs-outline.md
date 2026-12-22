# Harness V1 Documentation Outline

> **Status:** Draft outline (V1 only; V2 is out of scope and documented separately later).
> Ten of fourteen topic interviews are complete (`state-loop`, `skills`, `routing-workflow`, `system-one`, `error-learning`, `verification-review`, `hooks-safety`, `multi-agent`, `evaluation`, `observability`).
> Four topics await owner interviews: `overview`, `hosts`, `doc-governance`, and `engineering`.
> No existing documentation files have been moved yet.

## 1. Purpose and Status

This outline replaces scattered GitHub issues as the primary map of Harness V1 design, current behavior, history, and open work. It is written for a reader who has never opened the issue tracker.

- **Scope:** Harness V1 only. Existing files stay at their current paths until the content is written and approved.
- **Evidence discipline:** Design intent, owner observations, and implemented V1 behavior are labeled separately. No intent is presented as shipped functionality, and no owner observation is presented as measured experimental evidence.
- **Terminology:** Throughout this outline, **Status** always refers to the visible Harness Status block shown in agent responses. The separate machine-readable line emitted for training-data capture is called **the hidden turn label**.
- **Link convention:** Markdown links point only to files that exist today (relative to `docs/`). Planned destinations appear as inline code paths.

## 2. The Idea in One Page

Harness improves an agent's cognition across four connected needs: selecting the right knowledge at the right time, maintaining continuity across stateless model turns, recalling past experience instead of repeating costly mistakes, and feeding real outcomes back into future decisions.

Stateless model servers re-read the entire conversation on each round trip. To keep the agent oriented without relying on brittle, manually maintained TODO lists, Harness uses nested loops: a task breaks into phases marked by **Status**, each phase runs inner steps, and a slower learning loop turns outcomes and recurring errors into updated routing, skills, and reminders.

```mermaid
flowchart TD
    T["Task starts<br/>(human prompt or agent handoff)"] -.-> L0["Startup cognition:<br/>full error ledger + environment"]
    T --> R
    L0 -.-> R["Routing and workflow selection<br/>(tier + validated feasible path)"]
    R --> S["Phase boundary:<br/>visible Harness Status (outer loop)"]
    S --> X["Execute step with skills &amp; guards<br/>(inner sub-loop + point-of-action reminders)"]
    X --> V["Verify repeatable target<br/>(role-scoped checks + review)"]
    V -->|"Next phase"| S
    V -.->|"All needed behaviors handled"| SUM["End-of-workflow summary<br/>(errors, decisions, outcomes)"]
    SUM -.-> OBS["Observations &amp; cost/phase metrics<br/>(hidden turn label + usage data)"]
    V --> OBS
    X -.->|"Recurring or costly error"| EL["Error ledger / zoom-out / self-evolve"]
    EL -.-> L0
    OBS -.-> EV["Monthly self-comparison<br/>(+ auxiliary paired experiments)"]
    EV -.-> S1["System One training cycle<br/>(next step, skill, cost prediction)"]
    S1 -.-> R
    S1 -.-> X
```

*Dotted arrows mark paths that are only partially implemented or missing in V1:* general-session startup ledger delivery (currently managed Codex dispatches only), the end-of-workflow summary step, completed-phase counting for monthly evaluation, and System One prediction beyond `validity` / `intent` / `tier` (next step, skill selection, and cost are not yet predicted). The diagram represents the intended conceptual loop, not completed V1 runtime behavior.

## 3. Topic Map

| Folder | Role in the idea | Alignment with V1 | Main gap |
|---|---|---|---|
| `overview/` | Organizing thesis, architecture map, privacy and cost policy | Pending | Owner interview pending; V1 frames lifecycle constraints rather than cognition |
| `state-loop/` | Outer-loop Status continuity, session state, compaction, handoff | Partial | No dedicated doc; Codex prints Status too often ([#672](https://github.com/dyphn1/Harness-everything/issues/672)) |
| `routing-workflow/` | Cost/model triage (`tier`) and validated feasible paths (`workflow`) | Partial | `tier` classifies scope/risk, not cost/model; no end-of-workflow summary |
| `skills/` | Autonomous reusable principles, environment facts, naming, retention | Partial | Low real-run selection; no usage-to-pruning cycle; naming open |
| `hooks-safety/` | End-of-context reminders and first-layer reflex action gate | Partial | Missing attention-model rationale and paper citation; red-line list unconfirmed |
| `verification-review/` | Repeatable acceptance targets, role-scoped checks, cross-model review | Aligned | Role independence documented; cross-model diversity not required |
| `error-learning/` | Cost-based error ledger, startup + action-time recall, periodic reflection | Partial | No general-session startup delivery; only 2/51 records have `match` rules |
| `system-one/` | Low-cost local predictor for next best step, skill, and cost | Partial | Runtime outputs `validity` / `intent` / `tier` only; no next-step or cost output |
| `multi-agent/` | Lower-cost delegation, one-shot workers, five-item dispatch packets | Partial | Missing whole-picture/"why" in V1 packets (work board lives in V2) |
| `doc-governance/` | Document lifecycle, ADR/PRD contracts, evidence boundaries, U5 review | Pending | Owner interview pending; E1 reconciliation runtime retired |
| `hosts/` | Per-host adapters, capability matrix, packaging, live-host evidence | Pending | Owner interview pending; active host list and parity boundary unset |
| `evaluation/` | Monthly real-work self-comparison and auxiliary paired experiments | Partial | No monthly self-comparison runbook; paired benchmarks currently framed as primary |
| `observability/` | Cost per completed phase task, cross-model balance, skill process data | Partial | No completed-phase metric; `token-monitor` adoption conflicts with shipped `codeburn` |
| `engineering/` | CI, release, installer, portability, generated artifact ownership | Pending | Owner interview pending; CI/Windows maintenance posture unset |

## 4. Folder Structure

Each topic folder holds two core documents—`README.md` (intent, current V1 behavior, known limits, open work) and `history.md` (what was tried, why it changed, retired mechanisms, linked issues)—plus topic-specific reference docs.

```text
docs/
├── README.md                 Single entry point: topic map and reading order
├── overview/                 README.md, history.md, architecture, philosophy
├── state-loop/               README.md, history.md
├── routing-workflow/         README.md, history.md, routing, workflow-runtime
├── skills/                   README.md, history.md, skill-mesh, catalog/ (34 skills)
├── hooks-safety/             README.md, history.md, enforcement-locks, security-checklist
├── verification-review/      README.md, history.md, VERIFICATION, verifier-boundaries, contract-integrity
├── error-learning/           README.md, history.md, reflection, handling/
├── system-one/               README.md, history.md, routing, intent, observations, corpus, training, cycle, gates
├── multi-agent/              README.md, history.md, multi-agent-roles
├── doc-governance/           README.md, history.md, document-lifecycle, governed-index, evidence docs
├── hosts/                    README.md, history.md, platform matrix, per-host guides, certification
├── evaluation/               README.md, history.md, BENCHMARK_SOP
├── observability/            README.md, history.md, telemetry, usage-console
├── engineering/              README.md, history.md, repository-contract, release-evidence
├── adr/                      Architecture decision records (path unchanged)
├── roles/                    Source files for host-rules:sync subagents (path unchanged)
├── path-rules/               Source files for host-rules:sync path rules (path unchanged)
└── archive/                  Retired mechanisms and superseded plans (reference only)
```

Root-level repository convention files remain at the root: [README.md](../README.md), [AGENTS.md](../AGENTS.md), [ROADMAP.md](../ROADMAP.md), [PRIVACY.md](../PRIVACY.md), [SECURITY.md](../SECURITY.md), [SUPPORT.md](../SUPPORT.md), [CODE_OF_CONDUCT.md](../CODE_OF_CONDUCT.md), [CONTRIBUTING.md](../CONTRIBUTING.md), [RELEASING.md](../RELEASING.md), [CHANGELOG.md](../CHANGELOG.md), and [TERMS.md](../TERMS.md).

## 5. Topic Outlines

### 5.1 `overview/`

**Status:** Pending owner interview. No intent section is written yet.

**Repository facts:**
- Existing docs: [architecture.md](architecture.md), [philosophy.md](philosophy.md), [README.md](README.md), plus root [AGENTS.md](../AGENTS.md), [ROADMAP.md](../ROADMAP.md), [PRIVACY.md](../PRIVACY.md), [SECURITY.md](../SECURITY.md), [SUPPORT.md](../SUPPORT.md), [CODE_OF_CONDUCT.md](../CODE_OF_CONDUCT.md), [TERMS.md](../TERMS.md).
- Candidate archive doc (unconfirmed): [audit.md](audit.md).
- Current V1 framing centers on constraining lifecycle rather than reasoning and exposing behavior/workflow routing.
- Historical milestones for future `history.md`: [#438](https://github.com/dyphn1/Harness-everything/issues/438) (30-day usage and process audit), [#552](https://github.com/dyphn1/Harness-everything/issues/552) (2026-11 whole-project review), [#629](https://github.com/dyphn1/Harness-everything/issues/629), [#634](https://github.com/dyphn1/Harness-everything/issues/634).
- Assigned cross-cutting homes once confirmed: cost/model allocation policy (linked from `routing-workflow/`, `multi-agent/`, `system-one/`) and privacy boundary.

**Open issues:**
- [#591](https://github.com/dyphn1/Harness-everything/issues/591) — repository professionalization and public readiness (deferred).
- [#455](https://github.com/dyphn1/Harness-everything/issues/455) — prevention by construction and deterministic constraints for agent-generated code.
- [#403](https://github.com/dyphn1/Harness-everything/issues/403) — long-term Graph Engineering and feedback-loop evolution map.

**Open questions:** Pending owner interview on product scope, audience, public positioning, and how to frame the cognition thesis alongside V1's current philosophy.

### 5.2 `state-loop/`

**Intent:** Keep an agent oriented across stateless model round trips by placing a compact, repeated **Status** block at the boundaries of decomposed task phases. The model itself re-reads recent context to know where it is and what comes next, reducing compression-driven attention loss without brittle mutable TODO lists. Intra-phase tool calls and edits form inner sub-loops inside the outer **Status** loop.

**`README.md` headings:**
- Why stateless sessions need an outer loop (owner observation, not paired experimental evidence)
- The **Status** contract: four fields (`Current`, `Read / Evidence`, `Next`, optional `Risk / Blocked`) and phase cadence
- Session state persistence, compaction warnings, and handoff recovery (`hooks/scripts/lib/harness-state.js`, `hooks/scripts/state-persist.js`, `hooks/scripts/context-compact.js`, session-state portion of [reflection.md](reflection.md))
- Distinction between **Status** and the hidden turn label
- Known limits and open work

**`history.md` headings:**
- Evolution from mutable TODO lists to **Status**
- Standardizing the four-field block and visual hierarchy — [routing.md](routing.md), [workflow-runtime.md](workflow-runtime.md), [#215](https://github.com/dyphn1/Harness-everything/issues/215), [#218](https://github.com/dyphn1/Harness-everything/issues/218)
- Cadence discrepancy on Codex — [#672](https://github.com/dyphn1/Harness-everything/issues/672)

**Known gaps:**
- `state-loop/` currently has zero dedicated docs; relevant text is split across [routing.md](routing.md), [workflow-runtime.md](workflow-runtime.md), [architecture.md](architecture.md), and [reflection.md](reflection.md).
- V1 docs describe **Status** as user-visible progress and also trigger it on direction changes and long-run boundaries, not solely on decomposed phases.
- On Codex, **Status** appears on almost every reply ([#672](https://github.com/dyphn1/Harness-everything/issues/672)), which prevents reliable phase counting from **Status** blocks today.

**Open questions:** What defines one completed phase and which signal should count it (see Section 7).

### 5.3 `routing-workflow/`

**Intent:** Separate model-cost triage (`tier`) from execution guidance (`workflow`). A `tier` aims to avoid wasting strong models on simple work, while a `workflow` supplies a validated, feasible path—not the only valid path—so models stay grounded without excessive defensiveness. A workflow finishes when the needed behaviors have been handled (merged steps are acceptable) and ends with a summary of errors, decisions, and outcomes; Fable represents the highest engineering standard and awaits a cleaner name.

**`README.md` headings:**
- Intent: cost/model triage (`tier`) vs validated feasible paths (`workflow`)
- Current V1 tier and topology model (scope/complexity classification, not model allocation) — [routing.md](routing.md)
- Step-scoped knowledge bindings and workflow lifecycle — [workflow-runtime.md](workflow-runtime.md), `hooks/scripts/lib/binding-resolver.js`, `hooks/scripts/workflow-mutation-denied.js`
- Fable staged engineering standard (pending rename) — [architecture.md](architecture.md), [workflows/fable-mode.md](workflows/fable-mode.md)
- Known limits and open work

**`history.md` headings:**
- Initial tier routing and composed strategies — [#24](https://github.com/dyphn1/Harness-everything/issues/24), [#27](https://github.com/dyphn1/Harness-everything/issues/27), [#85](https://github.com/dyphn1/Harness-everything/issues/85)
- Numeric budget enforcement and retirement — [#133](https://github.com/dyphn1/Harness-everything/issues/133), [#190](https://github.com/dyphn1/Harness-everything/issues/190), [#197](https://github.com/dyphn1/Harness-everything/issues/197), [#202](https://github.com/dyphn1/Harness-everything/issues/202), [#273](https://github.com/dyphn1/Harness-everything/issues/273), [#275](https://github.com/dyphn1/Harness-everything/issues/275)
- Obligation strength and demand-driven step bindings — [#217](https://github.com/dyphn1/Harness-everything/issues/217), [#297](https://github.com/dyphn1/Harness-everything/issues/297), [#326](https://github.com/dyphn1/Harness-everything/issues/326)
- Router refinements and lexicon fixes — [#168](https://github.com/dyphn1/Harness-everything/issues/168), [#278](https://github.com/dyphn1/Harness-everything/issues/278), [#332](https://github.com/dyphn1/Harness-everything/issues/332), [#558](https://github.com/dyphn1/Harness-everything/issues/558), [#631](https://github.com/dyphn1/Harness-everything/issues/631), [#664](https://github.com/dyphn1/Harness-everything/issues/664)

**Known gaps:**
- V1 `tier` classifies scope/complexity and does not allocate models or costs.
- V1 has no general end-of-workflow summary/retrospective step.
- V1 requires a recorded disposition per declared step; equivalence when steps are merged is unspecified.
- Real-run observations show workflow state and task correctness can diverge ([#665](https://github.com/dyphn1/Harness-everything/issues/665), [#687](https://github.com/dyphn1/Harness-everything/issues/687)).
- Single Tier 3 keywords route to `fable-staged` ([#673](https://github.com/dyphn1/Harness-everything/issues/673)).
- Remaining open work: [#657](https://github.com/dyphn1/Harness-everything/issues/657) (multilingual recall for optional bindings), [#320](https://github.com/dyphn1/Harness-everything/issues/320) (dynamic decision graph).

**Open questions:** Whether single-keyword Tier 3 routing to Fable matches intent; new name for Fable and migration path from [#480](https://github.com/dyphn1/Harness-everything/issues/480).

### 5.4 `skills/`

**Intent:** Capture mandatory principles and easily missed environment realities as reusable skills so agents spend fewer tokens rediscovering them by trial and error. Agents invoke skills autonomously; the owner reviews them during periodic training cycles using usage data alongside outcomes. High-value workflow skills stay built in (including `todo-driven-workflow` for smaller models), while peripheral capabilities remain external candidates for periodic review.

**`README.md` headings:**
- Why skills exist: encoding principles and environment reality
- Skill mesh and authoring contract (`≤500` tokens, required sections) — [mechanism-first-skill-mesh.md](mechanism-first-skill-mesh.md)
- Built-in catalog (34 top-level skills under `docs/workflows/`, plus 4 nested Fable sub-skills) vs external discovery (`find-skills`) — [reflection.md](reflection.md)
- Retention review, usage vs actual invocation, and naming/registry home
- Known limits and open work

**`history.md` headings:**
- Catalog consolidation and token-gate hardening — [#11](https://github.com/dyphn1/Harness-everything/issues/11), [#23](https://github.com/dyphn1/Harness-everything/issues/23), [#30](https://github.com/dyphn1/Harness-everything/issues/30), [#44](https://github.com/dyphn1/Harness-everything/issues/44), [#55](https://github.com/dyphn1/Harness-everything/issues/55), [#174](https://github.com/dyphn1/Harness-everything/issues/174)
- Cross-skill contract alignment — [#213](https://github.com/dyphn1/Harness-everything/issues/213), [#243](https://github.com/dyphn1/Harness-everything/issues/243), [#266](https://github.com/dyphn1/Harness-everything/issues/266), [#270](https://github.com/dyphn1/Harness-everything/issues/270), [#274](https://github.com/dyphn1/Harness-everything/issues/274), [#276](https://github.com/dyphn1/Harness-everything/issues/276), [#277](https://github.com/dyphn1/Harness-everything/issues/277), [#649](https://github.com/dyphn1/Harness-everything/issues/649), [#663](https://github.com/dyphn1/Harness-everything/issues/663)
- Ephemeral external discovery — [#32](https://github.com/dyphn1/Harness-everything/issues/32), [#35](https://github.com/dyphn1/Harness-everything/issues/35)

**Known gaps:**
- Real sessions rarely select fitting skills ([#687](https://github.com/dyphn1/Harness-everything/issues/687)), and no V1 process links usage counts to periodic skill pruning.
- `find-skills` is flagged for review due to limited observed use outside one host.
- Domain-first naming is approved in [#480](https://github.com/dyphn1/Harness-everything/issues/480), but vocabulary home, metadata fields, and registry remain open: [#481](https://github.com/dyphn1/Harness-everything/issues/481), [#482](https://github.com/dyphn1/Harness-everything/issues/482).
- Remaining open work: [#650](https://github.com/dyphn1/Harness-everything/issues/650) (coverage gaps from the skill court), [#590](https://github.com/dyphn1/Harness-everything/issues/590) (independent skill packaging).

**Open questions:** Vocabulary home and migration choices for [#480](https://github.com/dyphn1/Harness-everything/issues/480)–[#482](https://github.com/dyphn1/Harness-everything/issues/482); fate of `find-skills` after review.

### 5.5 `hooks-safety/`

**Intent:** Inject short, high-signal context near the end of the prompt window at the moment an action occurs, complementing entry files at the start of context. Numeric retry counters and workflow hard locks were retired because stateless models have no reliable sense of repetition count and counters cannot tell when a problem is resolved. The action gate remains alongside host permissions as a first-layer reflex cue that makes the agent pause and inspect before risky actions.

**`README.md` headings:**
- Attention rationale: start-of-context entry files plus action-time hook reminders *(citation pending before publication)*
- Semantic contracts vs mechanical enforcement — [enforcement-locks.md](enforcement-locks.md)
- Active action-gate boundary (9 destructive/external rules in `hooks/scripts/action-gate-rules.json`) and host permission deferral — [../references/security-checklist.md](../references/security-checklist.md)
- Advisory guards (`boundary-guard.js`, `depth-guard.js`, `atomic-commit-check.js`)
- Dual delivery model (full startup cognition + short action-time reminder)
- Known limits and open work

**`history.md` headings:**
- Why cognitive locks and numeric counters were removed — [#188](https://github.com/dyphn1/Harness-everything/issues/188), [#190](https://github.com/dyphn1/Harness-everything/issues/190), [#206](https://github.com/dyphn1/Harness-everything/issues/206), [#229](https://github.com/dyphn1/Harness-everything/issues/229), [#394](https://github.com/dyphn1/Harness-everything/issues/394)
- Action-gate and guard hardening — [#90](https://github.com/dyphn1/Harness-everything/issues/90), [#99](https://github.com/dyphn1/Harness-everything/issues/99), [#100](https://github.com/dyphn1/Harness-everything/issues/100), [#107](https://github.com/dyphn1/Harness-everything/issues/107), [#135](https://github.com/dyphn1/Harness-everything/issues/135), [#166](https://github.com/dyphn1/Harness-everything/issues/166), [#283](https://github.com/dyphn1/Harness-everything/issues/283), [#508](https://github.com/dyphn1/Harness-everything/issues/508)

**Known gaps:**
- [enforcement-locks.md](enforcement-locks.md) explains the [#190](https://github.com/dyphn1/Harness-everything/issues/190) retirement in engineering terms rather than the stateless-model counting rationale.
- The start/end-of-context attention claim needs a primary citation before publication.
- There are no open issues assigned directly to `hooks-safety/`.

**Open questions:** Which action classes belong on the permanent red-line list requiring human confirmation vs reassessment cues.

### 5.6 `verification-review/`

**Intent:** Define completion as repeatable attainment of an objective acceptance target (a file state or observed behavior), never an accidental pass. Verification scope matches each role's cognitive scope: the coordinator runs full suites while workers verify only what they changed. Using a different model for review targets blind-spot diversity rather than formal independence alone.

**`README.md` headings:**
- Repeatable acceptance targets and evidence layers — [../VERIFICATION.md](../VERIFICATION.md), [adr/EVID-001.md](adr/EVID-001.md)
- Role-scoped verification: coordinator full suite vs worker targeted tests
- Verifier boundaries and contract integrity — [verifier-boundaries.md](verifier-boundaries.md), [contract-integrity.md](contract-integrity.md), [../contract-integrity/ADAPTERS.md](../contract-integrity/ADAPTERS.md), [../references/definition-of-done.md](../references/definition-of-done.md) *(candidate archive doc moved from `hooks-safety/`: [security-audit.md](security-audit.md))*
- Independent code review, stop gates, and solo-executor rule (settled in [#439](https://github.com/dyphn1/Harness-everything/issues/439))
- Known limits and open work

**`history.md` headings:**
- Contract integrity and TDD quality scoring — [#58](https://github.com/dyphn1/Harness-everything/issues/58), [#84](https://github.com/dyphn1/Harness-everything/issues/84)
- Stop-gate and verification-detection fixes — [#153](https://github.com/dyphn1/Harness-everything/issues/153), [#193](https://github.com/dyphn1/Harness-everything/issues/193), [#242](https://github.com/dyphn1/Harness-everything/issues/242), [#306](https://github.com/dyphn1/Harness-everything/issues/306), [#365](https://github.com/dyphn1/Harness-everything/issues/365), [#429](https://github.com/dyphn1/Harness-everything/issues/429), [#604](https://github.com/dyphn1/Harness-everything/issues/604), [#703](https://github.com/dyphn1/Harness-everything/issues/703)
- Structured review outputs and class sweeps — [#413](https://github.com/dyphn1/Harness-everything/issues/413), [#632](https://github.com/dyphn1/Harness-everything/issues/632), [#648](https://github.com/dyphn1/Harness-everything/issues/648)

**Known gaps:**
- V1 emphasizes role independence; cross-model diversity is not a general requirement.
- Remaining open work: [#538](https://github.com/dyphn1/Harness-everything/issues/538) (cross-host evidence and handoff convergence), [#329](https://github.com/dyphn1/Harness-everything/issues/329) (evidence-driven independent code review).

**Open questions:** Confirm whether [security-audit.md](security-audit.md) moves to `archive/` or stays active beside [verifier-boundaries.md](verifier-boundaries.md).

### 5.7 `error-learning/`

**Intent:** Admit errors into the ledger on a cost basis: frequent small errors whose cumulative rework exceeds caching cost, or single high-cost failures. Deliver full error cognition at task start (cacheable prefix) and keep short reminders at the point of action. Treat `error-ledger` (handling errors), `self-evolve` (periodic summaries of both successes and failures), and `zoom-out` (stepping back from looping trial and error) as stages of one experience-cognition cycle.

**`README.md` headings:**
- Cost-based admission and the three-stage learning cycle (`error-ledger`, `self-evolve`, `zoom-out`)
- Error ledger format, episodes, rounds, and local occurrence capture — `.agents/harness-everything/errors/README.md`, `scripts/errors-sync.js`, `scripts/errors-local.js`
- Dual delivery: startup cognition (managed Codex dispatch only today) and point-of-action reminders — [adr/ROUTE-001-error-lesson-delivery.md](adr/ROUTE-001-error-lesson-delivery.md), `hooks/scripts/ledger-lesson.js`
- Three-view error-handling map (`ASSESS` / `RESPOND`) — [error-handling/README.md](error-handling/README.md)
- `self-evolve`, `zoom-out`, and governed memory boundary — [reflection.md](reflection.md) *(excluding session-state portion moved to `state-loop/`)*
- Known limits and open work

**`history.md` headings:**
- Manual reflection, Rule-of-3, and retirement of forced reassessment — [#33](https://github.com/dyphn1/Harness-everything/issues/33), [#54](https://github.com/dyphn1/Harness-everything/issues/54), [#124](https://github.com/dyphn1/Harness-everything/issues/124), [#167](https://github.com/dyphn1/Harness-everything/issues/167), [#196](https://github.com/dyphn1/Harness-everything/issues/196), [#201](https://github.com/dyphn1/Harness-everything/issues/201), [#394](https://github.com/dyphn1/Harness-everything/issues/394)
- Ledger bootstrap, local store, and matcher evolution — [#134](https://github.com/dyphn1/Harness-everything/issues/134), [#477](https://github.com/dyphn1/Harness-everything/issues/477), [#479](https://github.com/dyphn1/Harness-everything/issues/479), [#484](https://github.com/dyphn1/Harness-everything/issues/484), [#496](https://github.com/dyphn1/Harness-everything/issues/496), [#498](https://github.com/dyphn1/Harness-everything/issues/498), [#502](https://github.com/dyphn1/Harness-everything/issues/502), [#518](https://github.com/dyphn1/Harness-everything/issues/518), [#527](https://github.com/dyphn1/Harness-everything/issues/527), [#532](https://github.com/dyphn1/Harness-everything/issues/532), [#541](https://github.com/dyphn1/Harness-everything/issues/541), [#545](https://github.com/dyphn1/Harness-everything/issues/545), [#633](https://github.com/dyphn1/Harness-everything/issues/633), [#712](https://github.com/dyphn1/Harness-everything/issues/712)
- Error-handling map and E-0002 convergence — [#473](https://github.com/dyphn1/Harness-everything/issues/473), [#474](https://github.com/dyphn1/Harness-everything/issues/474), [#576](https://github.com/dyphn1/Harness-everything/issues/576)

**Known gaps:**
- General sessions have no startup ledger delivery; only managed Codex dispatches receive the full ledger at start.
- Point-of-action delivery fires only for records with a `match` block (currently 2 of 51 records: `E-0003`, `E-0034`).
- The `Accept and retire` step exists in [error-handling/README.md](error-handling/README.md), but has no criterion for when a lesson is no longer required.
- `self-evolve` currently focuses on verified recovery and durable lesson candidates rather than periodic reviews of both successes and failures.
- Remaining open work: [#698](https://github.com/dyphn1/Harness-everything/issues/698), [#690](https://github.com/dyphn1/Harness-everything/issues/690), [#486](https://github.com/dyphn1/Harness-everything/issues/486), [#485](https://github.com/dyphn1/Harness-everything/issues/485), [#465](https://github.com/dyphn1/Harness-everything/issues/465), [#441](https://github.com/dyphn1/Harness-everything/issues/441), [#439](https://github.com/dyphn1/Harness-everything/issues/439), [#402](https://github.com/dyphn1/Harness-everything/issues/402), [#359](https://github.com/dyphn1/Harness-everything/issues/359), [#141](https://github.com/dyphn1/Harness-everything/issues/141).

**Open questions:** Criterion for retiring a ledger lesson; exact place of durable workspace memory inside the learning cycle; whether periodic retrospectives include successful decisions alongside errors.

### 5.8 `system-one/`

**Intent:** Use an inexpensive local model alongside the keyword router because static regex cannot handle agent-to-agent dispatch text and running large models for routing is too expensive. The target is predicting the best next step—including skill choice and cost—so error rate, elapsed time, and completion cost fall over successive training cycles. Agent self-labels are trusted when final inputs and outputs meet the goal, leaving process improvements to retrospectives.

**`README.md` headings:**
- Goal: low-cost local prediction of best next step, skill, and cost
- Current V1 scorer contract (`validity` / `intent` / `tier` only) and transports — [system-one-routing.md](system-one-routing.md), [system-one-intent.md](system-one-intent.md)
- Observations, hidden turn labels, and agent handoff header inputs — [system-one-observations.md](system-one-observations.md)
- Corpus preparation, training, calibration, and monthly cycles — [system-one-corpus.md](system-one-corpus.md), [system-one-training.md](system-one-training.md), [system-one-cycle.md](system-one-cycle.md), [system-one-intent-gates.md](system-one-intent-gates.md), [system-one-suggestion-gates.md](system-one-suggestion-gates.md)
- Research horizon vs shipped runtime

**`history.md` headings:**
- Early teacher experiments and H-layer rollout — [system-one-laya-training.md](system-one-laya-training.md) *(archive candidate)*, [#255](https://github.com/dyphn1/Harness-everything/issues/255), [#563](https://github.com/dyphn1/Harness-everything/issues/563), [#567](https://github.com/dyphn1/Harness-everything/issues/567), [#571](https://github.com/dyphn1/Harness-everything/issues/571), [#572](https://github.com/dyphn1/Harness-everything/issues/572)
- Observation store, cycle history, and cross-platform hardening — [#284](https://github.com/dyphn1/Harness-everything/issues/284), [#304](https://github.com/dyphn1/Harness-everything/issues/304), [#409](https://github.com/dyphn1/Harness-everything/issues/409), [#443](https://github.com/dyphn1/Harness-everything/issues/443), [#446](https://github.com/dyphn1/Harness-everything/issues/446), [#447](https://github.com/dyphn1/Harness-everything/issues/447), [#458](https://github.com/dyphn1/Harness-everything/issues/458), [#459](https://github.com/dyphn1/Harness-everything/issues/459), [#500](https://github.com/dyphn1/Harness-everything/issues/500)

**Known gaps:**
- V1 outputs only `validity` / `intent` / `tier`; it does not predict next step, skill, or cost.
- Current curves track classifier metrics rather than task error rate, elapsed time, and cost.
- Remaining open work: [#612](https://github.com/dyphn1/Harness-everything/issues/612), [#570](https://github.com/dyphn1/Harness-everything/issues/570), [#568](https://github.com/dyphn1/Harness-everything/issues/568), [#566](https://github.com/dyphn1/Harness-everything/issues/566), [#565](https://github.com/dyphn1/Harness-everything/issues/565), [#445](https://github.com/dyphn1/Harness-everything/issues/445), [#397](https://github.com/dyphn1/Harness-everything/issues/397), [#233](https://github.com/dyphn1/Harness-everything/issues/233).

**Open questions:** Whether best-next-action prediction should unify skill choice, model choice, workflow advancement, and stopping in one contract; archive confirmation for [system-one-laya-training.md](system-one-laya-training.md).

### 5.9 `multi-agent/`

**Intent:** Lower total cost by routing tasks to appropriately sized models and agents. Workers, testers, and reviewers are one-shot while the advisor stays long-lived, avoiding repeated cache reads and compaction waste on persistent worker contexts. Effective dispatch packets supply five elements: boundaries, completion target, references, error lookup, and the whole picture explaining why the slice matters.

**`README.md` headings:**
- Cost rationale and one-shot vs long-lived lifetimes
- Standing roles and verification boundaries — [multi-agent-roles.md](multi-agent-roles.md), `docs/roles/*.md`
- Five-item packet contract, dispatch CLI, runner profiles, and report writer
- Agent hand-off files (home here; cross-referenced from `routing-workflow/` and `system-one/`)
- Git and worktree isolation discipline (home here)
- V1 gap: whole-picture/"why" context (pointer to V2 work board)

**`history.md` headings:**
- From workspace templates to managed one-shot dispatch — [#1](https://github.com/dyphn1/Harness-everything/issues/1), [#26](https://github.com/dyphn1/Harness-everything/issues/26), [#43](https://github.com/dyphn1/Harness-everything/issues/43), [#466](https://github.com/dyphn1/Harness-everything/issues/466), [#468](https://github.com/dyphn1/Harness-everything/issues/468), [#497](https://github.com/dyphn1/Harness-everything/issues/497), [#610](https://github.com/dyphn1/Harness-everything/issues/610), [#647](https://github.com/dyphn1/Harness-everything/issues/647)
- Write-set checks and report-writer hardening — [#464](https://github.com/dyphn1/Harness-everything/issues/464), [#470](https://github.com/dyphn1/Harness-everything/issues/470), [#542](https://github.com/dyphn1/Harness-everything/issues/542)

**Known gaps:**
- V1 packets cover boundaries, target, references, and error lookup, but lack the whole picture and "why" (the work board that supplies it is V2 code and out of scope here).
- Remaining open work: [#661](https://github.com/dyphn1/Harness-everything/issues/661) (durable worker WIP and branch cleanup), [#660](https://github.com/dyphn1/Harness-everything/issues/660) (escalation ladder), [#659](https://github.com/dyphn1/Harness-everything/issues/659) (role contracts and test-scope boundaries), [#544](https://github.com/dyphn1/Harness-everything/issues/544) (quota-exhaustion shape).

**Open questions:** None beyond the cross-cutting cost/model allocation policy and V2 work-board boundary.

### 5.10 `doc-governance/`

**Status:** Pending owner interview. No intent section is written yet.

**Repository facts:**
- Existing docs: [document-lifecycle.md](document-lifecycle.md), [governed-index.md](governed-index.md), [doc-evidence-boundary.md](doc-evidence-boundary.md), [doc-evidence-baseline-binding.md](doc-evidence-baseline-binding.md), and eight ADRs under `docs/adr/` (`DOCS-001` through `DOCS-008`, paths unchanged).
- Archive candidates: [doc-workflow-reconciliation.md](doc-workflow-reconciliation.md) (E1 runtime retired in [#553](https://github.com/dyphn1/Harness-everything/issues/553)), [own-repo-governance-e1-plan-2026-10-25-2139.md](own-repo-governance-e1-plan-2026-10-25-2139.md).
- Historical milestones for future `history.md`: [#9](https://github.com/dyphn1/Harness-everything/issues/9), [#331](https://github.com/dyphn1/Harness-everything/issues/331), [#335](https://github.com/dyphn1/Harness-everything/issues/335), [#341](https://github.com/dyphn1/Harness-everything/issues/341), [#383](https://github.com/dyphn1/Harness-everything/issues/383), [#401](https://github.com/dyphn1/Harness-everything/issues/401), [#437](https://github.com/dyphn1/Harness-everything/issues/437), [#553](https://github.com/dyphn1/Harness-everything/issues/553), [#618](https://github.com/dyphn1/Harness-everything/issues/618).

**Open issues:**
- [#381](https://github.com/dyphn1/Harness-everything/issues/381) — close the authority-boundary enforcement gap after `#376`.
- [#350](https://github.com/dyphn1/Harness-everything/issues/350) — document pilot limitations: code→doc dependency edge and derivation hygiene.
- [#325](https://github.com/dyphn1/Harness-everything/issues/325) — documentation family, PRD/ADR governance, and `doc-change` workflow.

**Open questions:** Pending owner interview on which documents warrant formal governance, acceptable maintenance cost, and who holds authority for ordinary doc edits.

### 5.11 `hosts/`

**Status:** Pending owner interview. No intent section is written yet.

**Repository facts:**
- Existing docs: [hosts/README.md](hosts/README.md), [hosts/claude-code.md](hosts/claude-code.md), [hosts/codex.md](hosts/codex.md), [hosts/opencode.md](hosts/opencode.md), [hosts/antigravity.md](hosts/antigravity.md), [openai-plugin.md](openai-plugin.md), [codex-action-gate.md](codex-action-gate.md), [platform-capabilities.md](platform-capabilities.md), [platform-compatibility.json](platform-compatibility.json), [troubleshooting.md](troubleshooting.md), [../references/platform-advisory-template.md](../references/platform-advisory-template.md).
- Active constraint kept in `hosts/` (not archived): [claude-plugin-certification.md](claude-plugin-certification.md).
- Historical milestones for future `history.md`: [#37](https://github.com/dyphn1/Harness-everything/issues/37), [#72](https://github.com/dyphn1/Harness-everything/issues/72), [#78](https://github.com/dyphn1/Harness-everything/issues/78), [#86](https://github.com/dyphn1/Harness-everything/issues/86), [#102](https://github.com/dyphn1/Harness-everything/issues/102), [#109](https://github.com/dyphn1/Harness-everything/issues/109), [#127](https://github.com/dyphn1/Harness-everything/issues/127), [#210](https://github.com/dyphn1/Harness-everything/issues/210), [#323](https://github.com/dyphn1/Harness-everything/issues/323), [#362](https://github.com/dyphn1/Harness-everything/issues/362), [#450](https://github.com/dyphn1/Harness-everything/issues/450), [#453](https://github.com/dyphn1/Harness-everything/issues/453) (OpenCode V2-only), [#509](https://github.com/dyphn1/Harness-everything/issues/509), [#516](https://github.com/dyphn1/Harness-everything/issues/516), [#642](https://github.com/dyphn1/Harness-everything/issues/642), [#662](https://github.com/dyphn1/Harness-everything/issues/662), [#668](https://github.com/dyphn1/Harness-everything/issues/668), [#704](https://github.com/dyphn1/Harness-everything/issues/704).

**Open issues:**
- [#674](https://github.com/dyphn1/Harness-everything/issues/674) — Codex Stop hook output may not match the hook contract.
- [#577](https://github.com/dyphn1/Harness-everything/issues/577) — upstream Codex SessionEnd 3s clamp convergence.
- [#514](https://github.com/dyphn1/Harness-everything/issues/514) — retain real-host Antigravity lifecycle evidence.
- [#122](https://github.com/dyphn1/Harness-everything/issues/122) — Codex plugin-bundled hooks not mounted/discovered by live host.
- [#110](https://github.com/dyphn1/Harness-everything/issues/110) — align Codex action-gate with PermissionRequest and execpolicy semantics.
- [#82](https://github.com/dyphn1/Harness-everything/issues/82) — evaluate standalone skills vs plugin support across platforms.
- [#75](https://github.com/dyphn1/Harness-everything/issues/75) — publish Harness-everything to the ChatGPT Plugin Directory.

**Open questions:** Pending owner interview on daily hosts and roles, core-vs-adaptive feature parity, and whether to keep, downgrade, or remove Cursor/Copilot/Continue paths and ChatGPT plugin publishing ([#75](https://github.com/dyphn1/Harness-everything/issues/75)).

### 5.12 `evaluation/`

**Intent:** Judge whether Harness helps primarily through daily observation and month-over-month self-comparison on real work. Public benchmarks and other authors' skills serve as reference material because synthetic tasks diverge from everyday engineering. Unsuccessful experiments still matter when they expose behavior trade-offs across cycles; paired experiments remain necessary whenever a causal claim is made.

**`README.md` headings:**
- Primary evaluation: monthly self-comparison on real work
- Methodological limits: month-over-month cannot separate Harness changes from model updates and task mix
- Auxiliary evidence: paired behavioral benchmarks and public skill references — [../BENCHMARK_SOP.md](../BENCHMARK_SOP.md), [#71](https://github.com/dyphn1/Harness-everything/issues/71)
- Interpreting inconclusive or failed experiments as behavior trade-offs
- Known limits and open work

**`history.md` headings:**
- From early A/B plans to paired causal benchmarks — [#3](https://github.com/dyphn1/Harness-everything/issues/3), [#8](https://github.com/dyphn1/Harness-everything/issues/8), [#12](https://github.com/dyphn1/Harness-everything/issues/12), [#13](https://github.com/dyphn1/Harness-everything/issues/13), [#21](https://github.com/dyphn1/Harness-everything/issues/21), [#22](https://github.com/dyphn1/Harness-everything/issues/22), [#34](https://github.com/dyphn1/Harness-everything/issues/34), [#52](https://github.com/dyphn1/Harness-everything/issues/52), [#56](https://github.com/dyphn1/Harness-everything/issues/56)
- Post-`#190` benchmark and fixture hardening — [#198](https://github.com/dyphn1/Harness-everything/issues/198), [#253](https://github.com/dyphn1/Harness-everything/issues/253), [#271](https://github.com/dyphn1/Harness-everything/issues/271), [#290](https://github.com/dyphn1/Harness-everything/issues/290), [#308](https://github.com/dyphn1/Harness-everything/issues/308), [#311](https://github.com/dyphn1/Harness-everything/issues/311), [#312](https://github.com/dyphn1/Harness-everything/issues/312), [#313](https://github.com/dyphn1/Harness-everything/issues/313), [#314](https://github.com/dyphn1/Harness-everything/issues/314), [#315](https://github.com/dyphn1/Harness-everything/issues/315), [#318](https://github.com/dyphn1/Harness-everything/issues/318), [#597](https://github.com/dyphn1/Harness-everything/issues/597), [#605](https://github.com/dyphn1/Harness-everything/issues/605)

**Known gaps:**
- V1 has no monthly self-comparison runbook or real-work productivity pipeline.
- [../AGENTS.md](../AGENTS.md) and [../BENCHMARK_SOP.md](../BENCHMARK_SOP.md) currently frame paired synthetic benchmarks as the primary evidence bar rather than auxiliary to monthly self-comparison (while remaining required for causal claims).
- Remaining open work: [#578](https://github.com/dyphn1/Harness-everything/issues/578) (deferred measurement gates), [#231](https://github.com/dyphn1/Harness-everything/issues/231) (plugin eval sandbox hook gap), [#71](https://github.com/dyphn1/Harness-everything/issues/71) (reproducible paired benchmark evidence).

**Open questions:** None beyond defining the completed-phase denominator shared with `observability/`.

### 5.13 `observability/`

**Intent:** Track direct cost (input tokens, output tokens, spend) and completed phase tasks first; treat skill usage strictly as process data. Decisions to keep, replace, or remove a skill consider overall balance across multiple models rather than one model's behavior. When a model's native approach outperforms a skill, that skill becomes a candidate for replacement or removal.

**`README.md` headings:**
- Measurement priorities: cost and completed phase tasks first, skill usage as process data
- Local privacy-first telemetry — [telemetry.md](telemetry.md)
- Usage aggregation, skill scanning, and external `token-monitor` (`https://github.com/Javis603/token-monitor`) — [usage-console.md](usage-console.md), [usage-console-ui.md](usage-console-ui.md)
- Known limits and open work

**`history.md` headings:**
- Telemetry and session-scan reconciliation — [#683](https://github.com/dyphn1/Harness-everything/issues/683)
- Transition from shipped `codeburn`/AgentsView plans to owner's use of `token-monitor`

**Known gaps:**
- `telemetry/usage/aggregate.js` does not count completed phase tasks; counting from **Status** blocks is blocked by [#672](https://github.com/dyphn1/Harness-everything/issues/672).
- The owner now uses `token-monitor` for tokens and cost (it has no skill statistics), while the repository ships `codeburn` plus optional AgentsView plans.
- Remaining open work: [#681](https://github.com/dyphn1/Harness-everything/issues/681), [#680](https://github.com/dyphn1/Harness-everything/issues/680), [#679](https://github.com/dyphn1/Harness-everything/issues/679), [#678](https://github.com/dyphn1/Harness-everything/issues/678), [#676](https://github.com/dyphn1/Harness-everything/issues/676), [#598](https://github.com/dyphn1/Harness-everything/issues/598), [#83](https://github.com/dyphn1/Harness-everything/issues/83).

**Open questions:** Which tool stays authoritative for tokens/cost (`token-monitor` vs `codeburn`); what provides skill statistics; whether AgentsView integration ([#678](https://github.com/dyphn1/Harness-everything/issues/678)–[#681](https://github.com/dyphn1/Harness-everything/issues/681)) continues; what counts as one completed phase task.

### 5.14 `engineering/`

**Status:** Pending owner interview. No intent section is written yet.

**Repository facts:**
- Existing docs: [repository-contract.md](repository-contract.md) (generated by `npm run docs:sync`), [release-evidence.md](release-evidence.md), `docs/path-rules/skills.md`, `docs/path-rules/v2-runtime.md` (path-rules unchanged; V2 file excluded from V1 content), plus root [CONTRIBUTING.md](../CONTRIBUTING.md), [RELEASING.md](../RELEASING.md), [CHANGELOG.md](../CHANGELOG.md).
- Key tooling: `.github/workflows/ci.yml`, `semantic-release`, `plugin:sync`, `host-rules:sync`, `scripts/installer.js`, `scripts/generate-sbom.js`.
- Historical milestones for future `history.md`: [#2](https://github.com/dyphn1/Harness-everything/issues/2), [#6](https://github.com/dyphn1/Harness-everything/issues/6), [#7](https://github.com/dyphn1/Harness-everything/issues/7), [#42](https://github.com/dyphn1/Harness-everything/issues/42), [#80](https://github.com/dyphn1/Harness-everything/issues/80), [#104](https://github.com/dyphn1/Harness-everything/issues/104), [#117](https://github.com/dyphn1/Harness-everything/issues/117), [#221](https://github.com/dyphn1/Harness-everything/issues/221), [#222](https://github.com/dyphn1/Harness-everything/issues/222), [#415](https://github.com/dyphn1/Harness-everything/issues/415), [#548](https://github.com/dyphn1/Harness-everything/issues/548), [#601](https://github.com/dyphn1/Harness-everything/issues/601), [#602](https://github.com/dyphn1/Harness-everything/issues/602), [#621](https://github.com/dyphn1/Harness-everything/issues/621), [#706](https://github.com/dyphn1/Harness-everything/issues/706).

**Open issues:**
- [#392](https://github.com/dyphn1/Harness-everything/issues/392) — watch list for resource-contention test flakes (observe only).
- [#349](https://github.com/dyphn1/Harness-everything/issues/349) — long-term CI/test reliability and duration (Windows first).

**Open questions:** Pending owner interview on engineering quality priorities, acceptable CI/Windows maintenance burden, and release-readiness expectations.

## 6. Boundaries and Cross-Cutting Themes

### Key topic boundaries

| Overlapping pair / trio | Clear ownership |
|---|---|
| `state-loop/` vs `routing-workflow/` vs `hooks-safety/` | `state-loop/` owns **Status**, session state, and compaction; `routing-workflow/` owns tier, topology, step bindings (`binding-resolver.js`, `workflow-mutation-denied.js`); `hooks-safety/` owns hook mechanics and action-gate rules. |
| `hooks-safety/` vs `hosts/` | `hooks-safety/` owns shared semantics and action-gate rules; `hosts/` owns per-host adapters, packaging, live-host evidence, and [claude-plugin-certification.md](claude-plugin-certification.md). |
| `observability/` vs `system-one/` vs `evaluation/` | `observability/` owns raw collection and usage/cost reporting; `system-one/` owns local model training and inference; `evaluation/` owns judging real-work improvement. |
| `skills/` vs domain topics | `skills/` owns the catalog, authoring contract, naming, and retention policy; domain topics explain how their skills serve the subsystem. |
| `state-loop/` vs `error-learning/` | The session-state portion of [reflection.md](reflection.md) belongs to `state-loop/`; the rest stays in `error-learning/`. |
| Hand-off files | Home is `multi-agent/`; cross-referenced from `routing-workflow/` and `system-one/`. |
| Verifier security audit | [security-audit.md](security-audit.md) belongs to `verification-review/` (not `hooks-safety/`). |

### Cross-cutting themes and their homes

| Theme | Named home | Linked from |
|---|---|---|
| Cost and model allocation policy | `overview/` | `routing-workflow/`, `multi-agent/`, `system-one/` |
| Memory boundary | `error-learning/` | `state-loop/`, `overview/` |
| Privacy boundary | `overview/` | `observability/`, `system-one/`, `error-learning/` |
| Naming and registry normalization | `skills/` | `doc-governance/`, `engineering/` |
| Git and worktree discipline | `multi-agent/` | `skills/`, `routing-workflow/` |
| Knowledge delivered vs actually used | `skills/` | `error-learning/`, `observability/` |

## 7. Open Questions

Deduplicated from all inputs, excluding items already settled (the solo-review boundary was decided in [#439](https://github.com/dyphn1/Harness-everything/issues/439), and the domain-first naming direction was approved in [#480](https://github.com/dyphn1/Harness-everything/issues/480)):

1. **`hosts/` interview:** Which hosts are used daily and for what roles; should capabilities stay uniform across hosts or share core cognition with adaptive extras; keep, downgrade, or remove Cursor/Copilot/Continue paths and ChatGPT plugin publishing ([#75](https://github.com/dyphn1/Harness-everything/issues/75))?
2. **`doc-governance/` interview:** Which documents merit formal governance, what maintenance cost is acceptable, and who holds authority for ordinary doc changes?
3. **`engineering/` interview:** What are the engineering quality priorities, acceptable CI/Windows maintenance burden, and release-readiness expectations?
4. **`overview/` interview:** Who is the primary audience for V1, how should the cognition thesis be positioned publicly, and what belongs in long-term direction vs V1 scope?
5. **`routing-workflow/` — Fable trigger and rename:** Should a single Tier 3 keyword continue routing to `fable-staged` ([#673](https://github.com/dyphn1/Harness-everything/issues/673))? What is the replacement name for Fable, and where should the [#480](https://github.com/dyphn1/Harness-everything/issues/480) vocabulary and migration live?
6. **`routing-workflow/` — merged steps:** What evidence shows that one combined action satisfied multiple declared workflow obligations?
7. **`system-one/` — prediction target:** Should best-next-action prediction unify skill selection, model selection, workflow advancement, and stopping decisions in one contract?
8. **`error-learning/` — retirement and memory:** What criterion marks a ledger lesson as no longer required (under the existing `Accept and retire` step)? Where does durable workspace memory sit in the cycle? Should periodic retrospectives keep successful decisions alongside error lessons?
9. **`hooks-safety/` — red-line actions:** Which action classes require human authorization vs an agent reassessment cue?
10. **`observability/` — usage tooling:** Should `token-monitor` replace `codeburn` as the authoritative token/cost source, what provides skill statistics, and should AgentsView integration ([#678](https://github.com/dyphn1/Harness-everything/issues/678)–[#681](https://github.com/dyphn1/Harness-everything/issues/681)) continue?
11. **`observability/` & `evaluation/` — phase counting:** What counts as one completed phase task for monthly productivity measurement (especially after replans or partial completion), and what signal should count it now that [#672](https://github.com/dyphn1/Harness-everything/issues/672) blocks counting from **Status**?
12. **Archive confirmations:** Confirm whether [audit.md](audit.md), [security-audit.md](security-audit.md), [system-one-laya-training.md](system-one-laya-training.md), [doc-workflow-reconciliation.md](doc-workflow-reconciliation.md), and [own-repo-governance-e1-plan-2026-10-25-2139.md](own-repo-governance-e1-plan-2026-10-25-2139.md) move to `archive/`.
13. **Citation check:** Locate a primary citation for the design rationale that model attention peaks at the start and end of context before publishing that claim.

## 8. Migration Order

Moving files too early breaks code and tests that pin current paths (for example, `scripts/repository-contract.js` generates [repository-contract.md](repository-contract.md), and `scripts/error-handling-map.js` reads [error-handling/nodes.yaml](error-handling/nodes.yaml)).

1. **Complete the four pending interviews:** `hosts`, `doc-governance`, `engineering`, and `overview`.
2. **Resolve open decisions** that change outline structure (archive candidates, usage tool status, Fable naming).
3. **Write topic content in place first:** draft each topic's `README.md` and `history.md` under its planned folder while leaving existing referenced files at their current paths.
4. **Update cross-references and entry point:** rewrite [README.md](README.md) (inside `docs/`) as the single topic map once topic pages exist.
5. **Move existing files last:** relocate docs only alongside the code, generator, and test updates for every path with non-zero code references, verified by the repository consistency checks.
6. **Issue cleanup gate:** no GitHub issue is closed until the owner reviews and approves a per-issue disposition list linking each issue to the document section that replaces or tracks it.
