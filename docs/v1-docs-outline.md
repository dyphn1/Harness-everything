# Harness V1 Documentation Outline

> **Status:** Draft outline (V1 only; V2 is out of scope and documented separately later).
> All fourteen topic interviews are complete. Section 7 lists what is still undecided.
> The files are in their topic folders, except the ones under document policy, which move in a separate change. The topic `README.md` and `history.md` pages are not written yet.

## 1. Purpose and Status

This outline replaces scattered GitHub issues as the primary map of Harness V1 design, current behavior, history, and open work. It is written for a reader who has never opened the issue tracker.

- **Scope:** Harness V1 only.
- **Evidence discipline:** Design intent, owner observations, and implemented V1 behavior are labeled separately. No intent is presented as shipped functionality, and no owner observation is presented as measured experimental evidence.
- **Terminology:** Throughout this outline, **Status** always refers to the visible Harness Status block shown in agent responses. The separate machine-readable line emitted for training-data capture is called **the hidden turn label**.
- **Link convention:** Markdown links point only to files that exist today (relative to `docs/`). Planned destinations appear as inline code paths.

## 2. The Idea in One Page

Harness exists to close the cognition gap between a human and an agent. That gap runs both ways: an agent does not know the person, the project, or the machine it works on, while a person's own limits can hold the agent back. Two themes follow: **self-adaptation** (read the environment and choose a fitting path) and **self-evolution** (let real outcomes improve the next attempt).

"Cognition" alone is too broad to act on, so the work splits into the fourteen topics below. "Constrain the lifecycle, not the reasoning" stays a design principle—one way to close the gap, not a competing goal.

### How the problem kept moving

This follows the order in which the author ran into these problems, not a history of the technology.

| Problem met | What it led to | Topic |
|---|---|---|
| Giving an agent real actions | Wrapping existing programs as tools (MCP, late 2024) | `hosts/` |
| Knowing the person, the company and the task | Retrievable knowledge | `skills/` |
| Too much overlapping knowledge for limited attention | Layered, linked, lazily loaded knowledge | `skills/`, `hooks-safety/` |
| Knowing the next step and keeping state in long contexts | Workflows and **Status** | `routing-workflow/`, `state-loop/` |
| Usage limits and cost | Splitting, handing over and matching work to models | `multi-agent/`, `predictor/` |
| The human's own understanding limiting the agent | Suggestions and full context instead of forced methods | `overview/`, `hooks-safety/` |
| Capable agents causing unintended damage | Widening boundaries carefully; stopping only for irreversible or security-sensitive actions | `hooks-safety/` |

The first five limits belonged to the agent. The sixth belonged to the human, and one experience made it clear. Given a compiled program with no reference material, an agent pointed out likely errors. Checked against the source code, roughly seven in ten were right, reached by a method the author did not understand. The author then shared their own methods and point of view in full. The agent did more than learn them: by comparing two sources of information, it inferred likely problems in a third. (This is a personal observation, not a controlled measurement.)

The lesson is not to stand aside. It is to hand over full context without restricting how the agent uses it. The long-term aim is for each side to stop limiting the other, so together they achieve more than the product of their separate abilities.

### The loops

Harness supports an agent's cognition across four connected needs: picking the right knowledge at the right time, keeping continuity across stateless turns, recalling past experience instead of repeating costly mistakes, and feeding real outcomes back into future decisions.

Stateless model servers re-read the whole conversation on every turn. To stay oriented without brittle, hand-kept TODO lists, Harness uses nested loops: a task moves through phases marked by **Status**, each phase runs inner steps, and a slower learning loop turns outcomes and recurring errors into updated routing, skills, and reminders.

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
    X -.->|"Recurring or costly error"| EL["Error ledger / approach-reassess / experience-review"]
    EL -.-> L0
    OBS -.-> EV["Monthly self-comparison<br/>(+ auxiliary paired experiments)"]
    EV -.-> S1["System One training cycle<br/>(next step, skill, cost prediction)"]
    S1 -.-> R
    S1 -.-> X
```

*Dotted arrows mark paths that are partial or missing in V1:* startup ledger delivery for general sessions (currently managed Codex dispatches only), the end-of-workflow summary step, completed-phase counting for monthly evaluation, and System One prediction beyond `validity` / `intent` / `tier` (next step, skill selection, and cost are not predicted yet). The diagram shows the intended conceptual loop, not completed V1 runtime behavior.

## 3. Topic Map

| Folder | Role in the idea | Alignment with V1 | Main gap |
|---|---|---|---|
| `overview/` | Organizing thesis, architecture map, privacy and cost policy | Partial | Current text presents lifecycle constraints without the human-agent cognition gap behind them |
| `state-loop/` | Outer-loop Status continuity, session state, compaction, handoff | Partial | No dedicated doc; Codex prints Status too often ([#672](https://github.com/dyphn1/Harness-everything/issues/672)) |
| `routing-workflow/` | Cost/model triage (`tier`) and validated feasible paths (`workflow`) | Partial | `tier` classifies scope/risk, not cost/model; no end-of-workflow summary |
| `skills/` | Autonomous reusable principles, environment facts, naming, retention | Partial | Low real-run selection; no usage-to-pruning cycle; naming open |
| `hooks-safety/` | End-of-context reminders and first-layer reflex action gate | Partial | Missing attention-model rationale and paper citation; red-line list unconfirmed |
| `verification-review/` | Repeatable acceptance targets, role-scoped checks, cross-model review | Aligned | Role independence documented; cross-model diversity not required |
| `error-learning/` | Cost-based error ledger, startup + action-time recall, periodic reflection | Partial | No general-session startup delivery; only 2/51 records have `match` rules |
| `predictor/` | Low-cost local predictor for next best step, skill, and cost | Partial | Runtime outputs `validity` / `intent` / `tier` only; no next-step or cost output |
| `multi-agent/` | Lower-cost delegation, one-shot workers, five-item dispatch packets | Partial | Packets lack the whole picture and the "why"; the work board that supplies them is not part of V1 yet |
| `doc-governance/` | Keep every wording change necessary and acceptable in scope | Partial | Strict review still covers non-explanatory files such as test runners (`package.json` left it in rename batch 0) ([#381](https://github.com/dyphn1/Harness-everything/issues/381)) |
| `hosts/` | Different paths to the same purpose on each host | Partial | Uneven live-host evidence; Codex plugin hooks wait on upstream ([#122](https://github.com/dyphn1/Harness-everything/issues/122)) |
| `evaluation/` | Monthly real-work self-comparison and auxiliary paired experiments | Partial | No monthly self-comparison runbook; paired benchmarks currently framed as primary |
| `observability/` | Cost per completed phase task, cross-model balance, skill process data | Partial | No completed-phase metric; `token-monitor` adoption conflicts with shipped `codeburn` |
| `engineering/` | Cross-platform support and security first; release on every behavior change | Partial | Tests are not grouped by purpose; behavior changes committed as `docs` do not trigger a release |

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
├── predictor/                README.md, history.md, routing, intent, observations, corpus, training, cycle, gates
├── multi-agent/              README.md, history.md, multi-agent-roles
├── doc-governance/           README.md, history.md, document-lifecycle, governed-index, evidence docs
├── hosts/                    README.md, history.md, platform matrix, per-host guides, certification
├── evaluation/               README.md, history.md, BENCHMARK_SOP
├── observability/            README.md, history.md, telemetry, usage-console
├── engineering/              README.md, history.md, repository-contract, release-evidence
├── adr/                      Architecture decision records (path unchanged)
├── roles/                    Source files for host-rules:sync subagents (path unchanged)
├── path-rules/               Source files for host-rules:sync path rules (path unchanged)
└── archive/                  Retired mechanisms and superseded plans, only when old and new must both stay meaningful
```

Root-level repository convention files remain at the root: [README.md](../README.md), [AGENTS.md](../AGENTS.md), [ROADMAP.md](../ROADMAP.md), [PRIVACY.md](../PRIVACY.md), [SECURITY.md](../SECURITY.md), [SUPPORT.md](../SUPPORT.md), [CODE_OF_CONDUCT.md](../CODE_OF_CONDUCT.md), [CONTRIBUTING.md](../CONTRIBUTING.md), [RELEASING.md](../RELEASING.md), [CHANGELOG.md](../CHANGELOG.md), and [TERMS.md](../TERMS.md).

## 5. Topic Outlines

### 5.1 `overview/`

**Intent:** Explain why Harness exists: to close the cognition gap between human and agent through self-adaptation and self-evolution. It is written first for the owner and the agents working in this repository, then for colleagues, and then for other developers. V1 covers the work board, full context at the start of work, and next-step prediction. V2 keeps improving those pieces and focuses on self-evolution, the hardest part for V1.

**Repository facts:**
- Existing docs: [architecture.md](architecture.md), [philosophy.md](overview/philosophy.md), [README.md](README.md), plus root [AGENTS.md](../AGENTS.md), [ROADMAP.md](../ROADMAP.md), [PRIVACY.md](../PRIVACY.md), [SECURITY.md](../SECURITY.md), [SUPPORT.md](../SUPPORT.md), [CODE_OF_CONDUCT.md](../CODE_OF_CONDUCT.md), [TERMS.md](../TERMS.md).
- `audit.md`, a set of dated scorecards, was deleted as outdated; Git keeps it.
- Neither the root [README.md](../README.md) introduction nor [philosophy.md](overview/philosophy.md) names the cognition gap; both start from behavior control and lifecycle contracts.
- `history.md` will carry the full version of "How the problem kept moving" from Section 2.
- Historical milestones for future `history.md`: [#438](https://github.com/dyphn1/Harness-everything/issues/438) (30-day usage and process audit), [#552](https://github.com/dyphn1/Harness-everything/issues/552) (2026-11 whole-project review), [#629](https://github.com/dyphn1/Harness-everything/issues/629), [#634](https://github.com/dyphn1/Harness-everything/issues/634).
- Assigned cross-cutting homes once confirmed: cost/model allocation policy (linked from `routing-workflow/`, `multi-agent/`, `predictor/`) and privacy boundary.

**Open issues:**
- [#591](https://github.com/dyphn1/Harness-everything/issues/591) — repository professionalization and public readiness (deferred).
- [#455](https://github.com/dyphn1/Harness-everything/issues/455) — prevention by construction and deterministic constraints for agent-generated code.
- [#403](https://github.com/dyphn1/Harness-everything/issues/403) — long-term Graph Engineering and feedback-loop evolution map.

**Open questions:** What marks V1 as complete. Proposed: every gap in this outline is closed or explicitly moved to V2.

### 5.2 `state-loop/`

**Intent:** Keep an agent oriented across stateless model turns by placing a short, repeated **Status** block at the boundary of each decomposed task phase. By re-reading recent context, the model sees where it is and what comes next, cutting compression-driven attention loss without brittle, mutable TODO lists. Tool calls and edits inside each phase form inner sub-loops within the outer **Status** loop.

**`README.md` headings:**
- Why stateless sessions need an outer loop (owner observation, not paired experimental evidence)
- The **Status** contract: four fields (`Current`, `Read / Evidence`, `Next`, optional `Risk / Blocked`) and phase cadence
- Session state persistence, compaction warnings, and handoff recovery (`hooks/scripts/lib/harness-state.js`, `hooks/scripts/session-state-save.js`, `hooks/scripts/change-size-remind.js`, session-state portion of [reflection.md](error-learning/reflection.md))
- Distinction between **Status** and the hidden turn label
- Known limits and open work

**`history.md` headings:**
- Evolution from mutable TODO lists to **Status**
- Standardizing the four-field block and visual hierarchy — [routing.md](routing-workflow/routing.md), [workflow-runtime.md](routing-workflow/workflow-runtime.md), [#215](https://github.com/dyphn1/Harness-everything/issues/215), [#218](https://github.com/dyphn1/Harness-everything/issues/218)
- Cadence discrepancy on Codex — [#672](https://github.com/dyphn1/Harness-everything/issues/672)

**Known gaps:**
- `state-loop/` currently has zero dedicated docs; relevant text is split across [routing.md](routing-workflow/routing.md), [workflow-runtime.md](routing-workflow/workflow-runtime.md), [architecture.md](architecture.md), and [reflection.md](error-learning/reflection.md).
- V1 docs describe **Status** as user-visible progress and also trigger it on direction changes and long-run boundaries, not solely on decomposed phases.
- On Codex, **Status** appears on almost every reply ([#672](https://github.com/dyphn1/Harness-everything/issues/672)), which prevents reliable phase counting from **Status** blocks today.

**Open questions:** What defines one completed phase and which signal should count it (see Section 7).

### 5.3 `routing-workflow/`

**Intent:** Separate model-cost triage (`tier`) from execution guidance (`workflow`). A `tier` aims to keep simple work off strong models, while a `workflow` gives a validated, feasible path—not the only valid one—so models stay grounded without becoming overly defensive. A workflow finishes once the needed behaviors are handled (merged steps are fine) and ends with a summary of errors, decisions, and outcomes. Fable sets the highest engineering standard: understand the need, satisfy it, and leave room to prevent errors and absorb later change. It fits a feature as a whole, while simpler blocks inside it should be dispatched at their own cost level. Its new name is `team`.

**`README.md` headings:**
- Intent: cost/model triage (`tier`) vs validated feasible paths (`workflow`)
- Current V1 tier and topology model (scope/complexity classification, not model allocation) — [routing.md](routing-workflow/routing.md)
- Step-scoped knowledge bindings and workflow lifecycle — [workflow-runtime.md](routing-workflow/workflow-runtime.md), `hooks/scripts/lib/binding-resolver.js`, `hooks/scripts/workflow-mutation-denied.js`
- Fable staged engineering standard (pending rename) — [architecture.md](architecture.md), [workflows/team-run.md](skills/catalog/team-run.md)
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
- Choosing Fable for a whole feature is acceptable; matching each block inside it to a cheaper fitting worker is the main improvement. Small requests that merely mention a Tier 3 keyword still route to `team-staged` ([#673](https://github.com/dyphn1/Harness-everything/issues/673)).
- Remaining open work: [#657](https://github.com/dyphn1/Harness-everything/issues/657) (multilingual recall for optional bindings), [#320](https://github.com/dyphn1/Harness-everything/issues/320) (dynamic decision graph).

**Open questions:** None beyond the shared naming table (Section 6).

### 5.4 `skills/`

**Intent:** Package mandatory principles and easy-to-miss environment realities as reusable skills so agents spend fewer tokens rediscovering them by trial and error. Agents invoke skills on their own, and the owner reviews them in periodic training cycles using usage data alongside outcomes. High-value workflow skills stay built in (including `todo-track` for smaller models), while peripheral capabilities remain external candidates for periodic review.

**`README.md` headings:**
- Why skills exist: encoding principles and environment reality
- Skill mesh and authoring contract (`≤500` tokens, required sections) — [skill-mesh.md](skills/skill-mesh.md)
- Built-in catalog (34 top-level skills under `docs/skills/catalog/`, plus 4 nested Fable sub-skills) vs external discovery (`skill-find`) — [reflection.md](error-learning/reflection.md)
- Retention review, usage vs actual invocation, and naming/registry home
- Known limits and open work

**`history.md` headings:**
- Catalog consolidation and token-gate hardening — [#11](https://github.com/dyphn1/Harness-everything/issues/11), [#23](https://github.com/dyphn1/Harness-everything/issues/23), [#30](https://github.com/dyphn1/Harness-everything/issues/30), [#44](https://github.com/dyphn1/Harness-everything/issues/44), [#55](https://github.com/dyphn1/Harness-everything/issues/55), [#174](https://github.com/dyphn1/Harness-everything/issues/174)
- Cross-skill contract alignment — [#213](https://github.com/dyphn1/Harness-everything/issues/213), [#243](https://github.com/dyphn1/Harness-everything/issues/243), [#266](https://github.com/dyphn1/Harness-everything/issues/266), [#270](https://github.com/dyphn1/Harness-everything/issues/270), [#274](https://github.com/dyphn1/Harness-everything/issues/274), [#276](https://github.com/dyphn1/Harness-everything/issues/276), [#277](https://github.com/dyphn1/Harness-everything/issues/277), [#649](https://github.com/dyphn1/Harness-everything/issues/649), [#663](https://github.com/dyphn1/Harness-everything/issues/663)
- Ephemeral external discovery — [#32](https://github.com/dyphn1/Harness-everything/issues/32), [#35](https://github.com/dyphn1/Harness-everything/issues/35)

**Known gaps:**
- Real sessions rarely select fitting skills ([#687](https://github.com/dyphn1/Harness-everything/issues/687)), and no V1 process links usage counts to periodic skill pruning.
- `skill-find` is flagged for review due to limited observed use outside one host.
- Domain-first naming is approved in [#480](https://github.com/dyphn1/Harness-everything/issues/480), but vocabulary home, metadata fields, and registry remain open: [#481](https://github.com/dyphn1/Harness-everything/issues/481), [#482](https://github.com/dyphn1/Harness-everything/issues/482).
- Remaining open work: [#650](https://github.com/dyphn1/Harness-everything/issues/650) (coverage gaps from the skill court), [#590](https://github.com/dyphn1/Harness-everything/issues/590) (independent skill packaging).

**Open questions:** Vocabulary home and migration choices for [#480](https://github.com/dyphn1/Harness-everything/issues/480)–[#482](https://github.com/dyphn1/Harness-everything/issues/482); fate of `skill-find` after review.

### 5.5 `hooks-safety/`

**Intent:** Inject short, high-signal reminders near the end of the prompt window right as an action runs, complementing entry files at the start of context. Numeric retry counters and workflow hard locks were retired because stateless models cannot reliably track repeat counts and counters cannot tell when a problem is resolved. People are asked only when an action is irreversible or security-sensitive. Alongside host permissions, the action gate acts as a first-layer reflex cue that makes the agent pause and inspect before risky actions.

**`README.md` headings:**
- Attention rationale: start-of-context entry files plus action-time hook reminders *(citation pending before publication)*
- Semantic contracts vs mechanical enforcement — [enforcement-locks.md](hooks-safety/enforcement-locks.md)
- Active action-gate boundary (9 destructive/external rules in `hooks/scripts/action-gate-rules.json`) and host permission deferral — [../references/security-checklist.md](../references/security-checklist.md)
- Advisory guards (`context-read-remind.js`, `file-overwrite-remind.js`, `commit-atomic-remind.js`)
- Dual delivery model (full startup cognition + short action-time reminder)
- Known limits and open work

**`history.md` headings:**
- Why cognitive locks and numeric counters were removed — [#188](https://github.com/dyphn1/Harness-everything/issues/188), [#190](https://github.com/dyphn1/Harness-everything/issues/190), [#206](https://github.com/dyphn1/Harness-everything/issues/206), [#229](https://github.com/dyphn1/Harness-everything/issues/229), [#394](https://github.com/dyphn1/Harness-everything/issues/394)
- Action-gate and guard hardening — [#90](https://github.com/dyphn1/Harness-everything/issues/90), [#99](https://github.com/dyphn1/Harness-everything/issues/99), [#100](https://github.com/dyphn1/Harness-everything/issues/100), [#107](https://github.com/dyphn1/Harness-everything/issues/107), [#135](https://github.com/dyphn1/Harness-everything/issues/135), [#166](https://github.com/dyphn1/Harness-everything/issues/166), [#283](https://github.com/dyphn1/Harness-everything/issues/283), [#508](https://github.com/dyphn1/Harness-everything/issues/508)

**Known gaps:**
- [enforcement-locks.md](hooks-safety/enforcement-locks.md) explains the [#190](https://github.com/dyphn1/Harness-everything/issues/190) retirement in engineering terms rather than the stateless-model counting rationale.
- The start/end-of-context attention claim needs a primary citation before publication.
- There are no open issues assigned directly to `hooks-safety/`.

**Open questions:** None on the principle. The nine current action-gate rules still have to be checked against the "irreversible or security-sensitive" line.

### 5.6 `verification-review/`

**Intent:** Count work as done only when it repeatedly meets an objective acceptance target (a file state or observed behavior), never on an accidental pass. Verification matches each role's cognitive scope: the coordinator runs full suites, while workers verify only what they changed. Using a different model for review aims to catch blind spots through diversity rather than formal independence alone.

**`README.md` headings:**
- Repeatable acceptance targets and evidence layers — [../VERIFICATION.md](../VERIFICATION.md), [adr/EVID-001.md](adr/EVID-001.md)
- Role-scoped verification: coordinator full suite vs worker targeted tests
- Verifier boundaries and contract integrity — [verifier-boundaries.md](verification-review/verifier-boundaries.md), [contract-integrity.md](verification-review/contract-integrity.md), [../contract-integrity/ADAPTERS.md](../contract-integrity/ADAPTERS.md), [../references/definition-of-done.md](../references/definition-of-done.md) *(delete-or-archive candidate moved from `hooks-safety/`: [security-audit.md](verification-review/security-audit.md))*
- Independent code review, stop gates, and solo-executor rule (settled in [#439](https://github.com/dyphn1/Harness-everything/issues/439))
- Known limits and open work

**`history.md` headings:**
- Contract integrity and TDD quality scoring — [#58](https://github.com/dyphn1/Harness-everything/issues/58), [#84](https://github.com/dyphn1/Harness-everything/issues/84)
- Stop-gate and verification-detection fixes — [#153](https://github.com/dyphn1/Harness-everything/issues/153), [#193](https://github.com/dyphn1/Harness-everything/issues/193), [#242](https://github.com/dyphn1/Harness-everything/issues/242), [#306](https://github.com/dyphn1/Harness-everything/issues/306), [#365](https://github.com/dyphn1/Harness-everything/issues/365), [#429](https://github.com/dyphn1/Harness-everything/issues/429), [#604](https://github.com/dyphn1/Harness-everything/issues/604), [#703](https://github.com/dyphn1/Harness-everything/issues/703)
- Structured review outputs and class sweeps — [#413](https://github.com/dyphn1/Harness-everything/issues/413), [#632](https://github.com/dyphn1/Harness-everything/issues/632), [#648](https://github.com/dyphn1/Harness-everything/issues/648)

**Known gaps:**
- V1 emphasizes role independence; cross-model diversity is not a general requirement.
- Remaining open work: [#538](https://github.com/dyphn1/Harness-everything/issues/538) (cross-host evidence and handoff convergence), [#329](https://github.com/dyphn1/Harness-everything/issues/329) (evidence-driven independent code review).

**Open questions:** Confirm whether [security-audit.md](verification-review/security-audit.md) moves to `archive/` or stays active beside [verifier-boundaries.md](verification-review/verifier-boundaries.md).

### 5.7 `error-learning/`

**Intent:** Admit errors to the ledger on a cost basis: either frequent small errors whose total rework exceeds caching cost, or single high-cost failures. Deliver full error cognition at task start (as a cacheable prefix) and short reminders at the point of action. Treat `error-ledger` (handling errors), `experience-review` (periodic summaries of both successes and failures), and `approach-reassess` (stepping back from trial-and-error loops) as stages of one experience-cognition cycle.

**`README.md` headings:**
- Cost-based admission and the three-stage learning cycle (`error-ledger`, `experience-review`, `approach-reassess`)
- Error ledger format, episodes, rounds, and local occurrence capture — `.agents/harness-everything/errors/README.md`, `scripts/experience-index-sync.js`, `scripts/experience-draft-manage.js`
- Dual delivery: startup cognition (managed Codex dispatch only today) and point-of-action reminders — [adr/ROUTE-001-error-lesson-delivery.md](adr/ROUTE-001-error-lesson-delivery.md), `hooks/scripts/experience-deliver.js`
- Three-view error-handling map (`ASSESS` / `RESPOND`) — [error-handling/README.md](error-learning/handling/README.md)
- `experience-review`, `approach-reassess`, and governed memory boundary — [reflection.md](error-learning/reflection.md) *(excluding session-state portion moved to `state-loop/`)*
- Known limits and open work

**`history.md` headings:**
- Manual reflection, Rule-of-3, and retirement of forced reassessment — [#33](https://github.com/dyphn1/Harness-everything/issues/33), [#54](https://github.com/dyphn1/Harness-everything/issues/54), [#124](https://github.com/dyphn1/Harness-everything/issues/124), [#167](https://github.com/dyphn1/Harness-everything/issues/167), [#196](https://github.com/dyphn1/Harness-everything/issues/196), [#201](https://github.com/dyphn1/Harness-everything/issues/201), [#394](https://github.com/dyphn1/Harness-everything/issues/394)
- Ledger bootstrap, local store, and matcher evolution — [#134](https://github.com/dyphn1/Harness-everything/issues/134), [#477](https://github.com/dyphn1/Harness-everything/issues/477), [#479](https://github.com/dyphn1/Harness-everything/issues/479), [#484](https://github.com/dyphn1/Harness-everything/issues/484), [#496](https://github.com/dyphn1/Harness-everything/issues/496), [#498](https://github.com/dyphn1/Harness-everything/issues/498), [#502](https://github.com/dyphn1/Harness-everything/issues/502), [#518](https://github.com/dyphn1/Harness-everything/issues/518), [#527](https://github.com/dyphn1/Harness-everything/issues/527), [#532](https://github.com/dyphn1/Harness-everything/issues/532), [#541](https://github.com/dyphn1/Harness-everything/issues/541), [#545](https://github.com/dyphn1/Harness-everything/issues/545), [#633](https://github.com/dyphn1/Harness-everything/issues/633), [#712](https://github.com/dyphn1/Harness-everything/issues/712)
- Error-handling map and E-0002 convergence — [#473](https://github.com/dyphn1/Harness-everything/issues/473), [#474](https://github.com/dyphn1/Harness-everything/issues/474), [#576](https://github.com/dyphn1/Harness-everything/issues/576)

**Known gaps:**
- General sessions have no startup ledger delivery; only managed Codex dispatches receive the full ledger at start.
- Point-of-action delivery fires only for records with a `match` block (currently 2 of 51 records: `E-0003`, `E-0034`).
- The `Accept and retire` step exists in [error-handling/README.md](error-learning/handling/README.md), but does not yet state the agreed criterion: a lesson retires on its long-term trend, once a mechanism prevents the error or the environment has changed. A quiet period alone is not enough, because the reminder may be the reason for it.
- `experience-review` currently focuses on verified recovery and durable lesson candidates rather than periodic reviews of both successes and failures.
- Remaining open work: [#698](https://github.com/dyphn1/Harness-everything/issues/698), [#690](https://github.com/dyphn1/Harness-everything/issues/690), [#486](https://github.com/dyphn1/Harness-everything/issues/486), [#485](https://github.com/dyphn1/Harness-everything/issues/485), [#465](https://github.com/dyphn1/Harness-everything/issues/465), [#441](https://github.com/dyphn1/Harness-everything/issues/441), [#439](https://github.com/dyphn1/Harness-everything/issues/439), [#402](https://github.com/dyphn1/Harness-everything/issues/402), [#359](https://github.com/dyphn1/Harness-everything/issues/359), [#141](https://github.com/dyphn1/Harness-everything/issues/141).

**Open questions:** Exact place of durable workspace memory inside the learning cycle; whether periodic retrospectives include successful decisions alongside errors.

### 5.8 `predictor/`

**Intent:** Pair a low-cost local model with the keyword router, because static regex cannot handle agent-to-agent dispatch text and running large models for routing costs too much. The target is to predict the best next step—including skill choice and cost—so error rate, elapsed time, and completion cost fall across training cycles. Agent self-labels are trusted whenever final inputs and outputs meet the goal, leaving process improvements to retrospectives.

**`README.md` headings:**
- Goal: low-cost local prediction of best next step, skill, and cost
- Current V1 scorer contract (`validity` / `intent` / `tier` only) and transports — [routing.md](predictor/routing.md), [intent.md](predictor/intent.md)
- Observations, hidden turn labels, and agent handoff header inputs — [observations.md](predictor/observations.md)
- Corpus preparation, training, calibration, and monthly cycles — [corpus.md](predictor/corpus.md), [training.md](predictor/training.md), [cycle.md](predictor/cycle.md), [intent-gates.md](predictor/intent-gates.md), [suggestion-gates.md](predictor/suggestion-gates.md)
- Research horizon vs shipped runtime

**`history.md` headings:**
- Early teacher experiments and H-layer rollout — [dense-training.md](predictor/dense-training.md) *(delete-or-archive candidate)*, [#255](https://github.com/dyphn1/Harness-everything/issues/255), [#563](https://github.com/dyphn1/Harness-everything/issues/563), [#567](https://github.com/dyphn1/Harness-everything/issues/567), [#571](https://github.com/dyphn1/Harness-everything/issues/571), [#572](https://github.com/dyphn1/Harness-everything/issues/572)
- Observation store, cycle history, and cross-platform hardening — [#284](https://github.com/dyphn1/Harness-everything/issues/284), [#304](https://github.com/dyphn1/Harness-everything/issues/304), [#409](https://github.com/dyphn1/Harness-everything/issues/409), [#443](https://github.com/dyphn1/Harness-everything/issues/443), [#446](https://github.com/dyphn1/Harness-everything/issues/446), [#447](https://github.com/dyphn1/Harness-everything/issues/447), [#458](https://github.com/dyphn1/Harness-everything/issues/458), [#459](https://github.com/dyphn1/Harness-everything/issues/459), [#500](https://github.com/dyphn1/Harness-everything/issues/500)

**Known gaps:**
- V1 outputs only `validity` / `intent` / `tier`; it does not predict next step, skill, or cost.
- Current curves track classifier metrics rather than task error rate, elapsed time, and cost.
- Remaining open work: [#612](https://github.com/dyphn1/Harness-everything/issues/612), [#570](https://github.com/dyphn1/Harness-everything/issues/570), [#568](https://github.com/dyphn1/Harness-everything/issues/568), [#566](https://github.com/dyphn1/Harness-everything/issues/566), [#565](https://github.com/dyphn1/Harness-everything/issues/565), [#445](https://github.com/dyphn1/Harness-everything/issues/445), [#397](https://github.com/dyphn1/Harness-everything/issues/397), [#233](https://github.com/dyphn1/Harness-everything/issues/233).

**Open questions:** Whether best-next-action prediction should unify skill choice, model choice, workflow advancement, and stopping in one contract; archive confirmation for [dense-training.md](predictor/dense-training.md).

### 5.9 `multi-agent/`

**Intent:** Lower total cost by routing each task to an appropriately sized model and agent. Workers, testers, and reviewers run one-shot while the advisor stays long-lived, avoiding repeated cache reads and compaction waste in persistent worker contexts. Effective dispatch packets provide five things: boundaries, completion target, references, error lookup, and the whole picture explaining why the slice matters.

**`README.md` headings:**
- Cost rationale and one-shot vs long-lived lifetimes
- Standing roles and verification boundaries — [multi-agent-roles.md](multi-agent/multi-agent-roles.md), `docs/roles/*.md`
- Five-item packet contract, dispatch CLI, runner profiles, and report writer
- Agent hand-off files (home here; cross-referenced from `routing-workflow/` and `predictor/`)
- Git and worktree isolation discipline (home here)
- Matching work to worker traits (see the table below)
- Whole-picture and "why" context through the work board (planned for V1)

**`history.md` headings:**
- From workspace templates to managed one-shot dispatch — [#1](https://github.com/dyphn1/Harness-everything/issues/1), [#26](https://github.com/dyphn1/Harness-everything/issues/26), [#43](https://github.com/dyphn1/Harness-everything/issues/43), [#466](https://github.com/dyphn1/Harness-everything/issues/466), [#468](https://github.com/dyphn1/Harness-everything/issues/468), [#497](https://github.com/dyphn1/Harness-everything/issues/497), [#610](https://github.com/dyphn1/Harness-everything/issues/610), [#647](https://github.com/dyphn1/Harness-everything/issues/647)
- Write-set checks and report-write hardening — [#464](https://github.com/dyphn1/Harness-everything/issues/464), [#470](https://github.com/dyphn1/Harness-everything/issues/470), [#542](https://github.com/dyphn1/Harness-everything/issues/542)

**Known gaps:**
- V1 packets cover boundaries, target, references, and error lookup, but lack the whole picture and "why". The work board that supplies them belongs in V1, but its code currently lives under `v2/`.
- Remaining open work: [#661](https://github.com/dyphn1/Harness-everything/issues/661) (durable worker WIP and branch cleanup), [#660](https://github.com/dyphn1/Harness-everything/issues/660) (escalation ladder), [#659](https://github.com/dyphn1/Harness-everything/issues/659) (role contracts and test-scope boundaries), [#544](https://github.com/dyphn1/Harness-everything/issues/544) (quota-exhaustion shape).

**Worker traits** (owner observation; model names change quickly, so this table describes traits):

| Trait | Suitable work | What the packet must supply |
|---|---|---|
| Low-cost, reasons well, but overthinks and runs slowly | Implementation that needs reasoning | The whole picture and clear boundaries |
| Fast, with shallower reasoning | Single fixes, documents, scripts | A small scope with a clear answer |

**Open questions:** How the work board moves from `v2/` into V1.

### 5.10 `doc-governance/`

**Intent:** Govern wording, because a small change in phrasing can shift how different agents behave. Every edit must be necessary and stay within an acceptable scope. Governance applies to explanatory documents. Agents handle the maintenance, while the owner reads only the explanation of what changed. Work moves from design, to project documents, to implementation, so agents see what is changing and why before they build it.

**Working rules:**
- Prefer diagrams paired with short lists over plain prose; in the owner's practice, this has helped every model used.
- Delete outdated documents, because Git keeps them. Archive a document only when both old and new versions must stay meaningful.
- `package.json` is outside the strict review tier. The guard code and policy JSON stay in it, because no other check would notice a mistake in the rules themselves.

**Repository facts:**
- Existing docs: [document-lifecycle.md](document-lifecycle.md), [governed-index.md](governed-index.md), [doc-evidence-boundary.md](doc-governance/doc-evidence-boundary.md), [doc-evidence-baseline-binding.md](doc-governance/doc-evidence-baseline-binding.md), and eight ADRs under `docs/adr/` (`DOCS-001` through `DOCS-008`, paths unchanged).
- Delete-or-archive candidates: [doc-workflow-reconciliation.md](doc-workflow-reconciliation.md) (E1 runtime retired in [#553](https://github.com/dyphn1/Harness-everything/issues/553)), [own-repo-governance-e1-plan-2026-10-25-2139.md](own-repo-governance-e1-plan-2026-10-25-2139.md).
- Historical milestones for future `history.md`: [#9](https://github.com/dyphn1/Harness-everything/issues/9), [#331](https://github.com/dyphn1/Harness-everything/issues/331), [#335](https://github.com/dyphn1/Harness-everything/issues/335), [#341](https://github.com/dyphn1/Harness-everything/issues/341), [#383](https://github.com/dyphn1/Harness-everything/issues/383), [#401](https://github.com/dyphn1/Harness-everything/issues/401), [#437](https://github.com/dyphn1/Harness-everything/issues/437), [#553](https://github.com/dyphn1/Harness-everything/issues/553), [#618](https://github.com/dyphn1/Harness-everything/issues/618).

**Open issues:**
- [#381](https://github.com/dyphn1/Harness-everything/issues/381) — close the authority-boundary enforcement gap after `#376`.
- [#350](https://github.com/dyphn1/Harness-everything/issues/350) — document pilot limitations: code→doc dependency edge and derivation hygiene.
- [#325](https://github.com/dyphn1/Harness-everything/issues/325) — documentation family, PRD/ADR governance, and `doc-change` workflow.

**Open questions:** What mechanism keeps documents from scattering again.

### 5.11 `hosts/`

**Intent:** Give every host a path to the same purpose without forcing identical features. Models and hosts have different strengths, so equal treatment for its own sake wastes effort; when one does something best, the others learn from it. One shared set of rules applies on every machine. Cursor, Copilot, Continue, and the ChatGPT Plugin Directory path stay supported because colleagues may use any of them, and each is labeled with the actual evidence behind it.

**Repository facts:**
- Existing docs: [hosts/README.md](hosts/README.md), [hosts/claude-code.md](hosts/claude-code.md), [hosts/codex.md](hosts/codex.md), [hosts/opencode.md](hosts/opencode.md), [hosts/antigravity.md](hosts/antigravity.md), [openai-plugin.md](hosts/openai-plugin.md), [codex-action-gate.md](hosts/codex-action-gate.md), [platform-capabilities.md](hosts/platform-capabilities.md), [platform-compatibility.json](hosts/platform-compatibility.json), [troubleshooting.md](hosts/troubleshooting.md), [../references/platform-advisory-template.md](../references/platform-advisory-template.md).
- Active constraint kept in `hosts/` (not archived): [claude-plugin-certification.md](hosts/claude-plugin-certification.md).
- Historical milestones for future `history.md`: [#37](https://github.com/dyphn1/Harness-everything/issues/37), [#72](https://github.com/dyphn1/Harness-everything/issues/72), [#78](https://github.com/dyphn1/Harness-everything/issues/78), [#86](https://github.com/dyphn1/Harness-everything/issues/86), [#102](https://github.com/dyphn1/Harness-everything/issues/102), [#109](https://github.com/dyphn1/Harness-everything/issues/109), [#127](https://github.com/dyphn1/Harness-everything/issues/127), [#210](https://github.com/dyphn1/Harness-everything/issues/210), [#323](https://github.com/dyphn1/Harness-everything/issues/323), [#362](https://github.com/dyphn1/Harness-everything/issues/362), [#450](https://github.com/dyphn1/Harness-everything/issues/450), [#453](https://github.com/dyphn1/Harness-everything/issues/453) (OpenCode V2-only), [#509](https://github.com/dyphn1/Harness-everything/issues/509), [#516](https://github.com/dyphn1/Harness-everything/issues/516), [#642](https://github.com/dyphn1/Harness-everything/issues/642), [#662](https://github.com/dyphn1/Harness-everything/issues/662), [#668](https://github.com/dyphn1/Harness-everything/issues/668), [#704](https://github.com/dyphn1/Harness-everything/issues/704).

**Open issues:**
- [#674](https://github.com/dyphn1/Harness-everything/issues/674) — Codex Stop hook output may not match the hook contract. Next step: check it on a live Codex host.
- [#577](https://github.com/dyphn1/Harness-everything/issues/577) — upstream Codex SessionEnd 3s clamp convergence.
- [#514](https://github.com/dyphn1/Harness-everything/issues/514) — retain real-host Antigravity lifecycle evidence.
- [#122](https://github.com/dyphn1/Harness-everything/issues/122) — Codex plugin-bundled hooks not mounted/discovered by live host. Waiting on upstream.
- [#110](https://github.com/dyphn1/Harness-everything/issues/110) — align Codex action-gate with PermissionRequest and execpolicy semantics.
- [#82](https://github.com/dyphn1/Harness-everything/issues/82) — evaluate standalone skills vs plugin support across platforms.
- [#75](https://github.com/dyphn1/Harness-everything/issues/75) — publish Harness-everything to the ChatGPT Plugin Directory.

**Open questions:** None.

### 5.12 `evaluation/`

**Intent:** Judge whether Harness helps primarily through daily observation and month-over-month self-comparison on real work. Public benchmarks and other authors' skills serve as reference material, because synthetic tasks differ from everyday engineering. Unsuccessful experiments still matter when they expose behavior trade-offs across cycles, and paired experiments remain required whenever a causal claim is made.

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

**Intent:** Measure direct cost (input tokens, output tokens, spend) and completed phase tasks first, and treat skill usage strictly as process data. Decisions to keep, replace, or remove a skill weigh overall balance across multiple models rather than one model's behavior. When a model's native approach outperforms a skill, that skill becomes a candidate for replacement or removal.

**`README.md` headings:**
- Measurement priorities: cost and completed phase tasks first, skill usage as process data
- Local privacy-first telemetry — [telemetry.md](observability/telemetry.md)
- Usage aggregation, skill scanning, and external `token-monitor` (`https://github.com/Javis603/token-monitor`) — [usage-console.md](observability/usage-console.md), [usage-console-ui.md](observability/usage-console-ui.md)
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

**Intent:** Put cross-platform support and security first. Windows is the main platform for intended users, so its coverage cannot shrink; save time by choosing tests that match the change. Any behavior change should trigger an automatic release.

**Planned direction:**
- Group tests in multiple levels: topic, protected component, and purpose (behavior, security boundary, portability, packaging, document consistency). The exact levels are not final.
- Select test groups from the change scope. Security and portability groups always run on Windows, and an unclear scope runs everything.
- Name tests for what they protect. Today, 181 of the 253 top-level test files in `ci/` are named after an issue or slice code.
- Release whenever content delivered to agents changes, regardless of commit type. Skill text edited in a `docs` commit does not trigger a release today.

**Repository facts:**
- Existing docs: [repository-contract.md](engineering/repository-contract.md) (generated by `npm run docs:sync`), [release-evidence.md](engineering/release-evidence.md), `docs/path-rules/skills.md`, `docs/path-rules/v2-runtime.md` (path-rules unchanged; V2 file excluded from V1 content), plus root [CONTRIBUTING.md](../CONTRIBUTING.md), [RELEASING.md](../RELEASING.md), [CHANGELOG.md](../CHANGELOG.md).
- Key tooling: `.github/workflows/ci.yml`, `semantic-release`, `plugin:sync`, `host-rules:sync`, `scripts/harness-install.js`, `scripts/sbom-generate.js`.
- Historical milestones for future `history.md`: [#2](https://github.com/dyphn1/Harness-everything/issues/2), [#6](https://github.com/dyphn1/Harness-everything/issues/6), [#7](https://github.com/dyphn1/Harness-everything/issues/7), [#42](https://github.com/dyphn1/Harness-everything/issues/42), [#80](https://github.com/dyphn1/Harness-everything/issues/80), [#104](https://github.com/dyphn1/Harness-everything/issues/104), [#117](https://github.com/dyphn1/Harness-everything/issues/117), [#221](https://github.com/dyphn1/Harness-everything/issues/221), [#222](https://github.com/dyphn1/Harness-everything/issues/222), [#415](https://github.com/dyphn1/Harness-everything/issues/415), [#548](https://github.com/dyphn1/Harness-everything/issues/548), [#601](https://github.com/dyphn1/Harness-everything/issues/601), [#602](https://github.com/dyphn1/Harness-everything/issues/602), [#621](https://github.com/dyphn1/Harness-everything/issues/621), [#706](https://github.com/dyphn1/Harness-everything/issues/706).

**Open issues:**
- [#392](https://github.com/dyphn1/Harness-everything/issues/392) — watch list for resource-contention test flakes (observe only).
- [#349](https://github.com/dyphn1/Harness-everything/issues/349) — long-term CI/test reliability and duration (Windows first).

**Open questions:** The final test classification levels; how to detect that a change affects behavior.

## 6. Boundaries and Cross-Cutting Themes

### Key topic boundaries

| Overlapping pair / trio | Clear ownership |
|---|---|
| `state-loop/` vs `routing-workflow/` vs `hooks-safety/` | `state-loop/` owns **Status**, session state, and compaction; `routing-workflow/` owns tier, topology, step bindings (`binding-resolver.js`, `workflow-mutation-denied.js`); `hooks-safety/` owns hook mechanics and action-gate rules. |
| `hooks-safety/` vs `hosts/` | `hooks-safety/` owns shared semantics and action-gate rules; `hosts/` owns per-host adapters, packaging, live-host evidence, and [claude-plugin-certification.md](hosts/claude-plugin-certification.md). |
| `observability/` vs `predictor/` vs `evaluation/` | `observability/` owns raw collection and usage/cost reporting; `predictor/` owns local model training and inference; `evaluation/` owns judging real-work improvement. |
| `skills/` vs domain topics | `skills/` owns the catalog, authoring contract, naming, and retention policy; domain topics explain how their skills serve the subsystem. |
| `state-loop/` vs `error-learning/` | The session-state portion of [reflection.md](error-learning/reflection.md) belongs to `state-loop/`; the rest stays in `error-learning/`. |
| Hand-off files | Home is `multi-agent/`; cross-referenced from `routing-workflow/` and `predictor/`. |
| Verifier security audit | [security-audit.md](verification-review/security-audit.md) belongs to `verification-review/` (not `hooks-safety/`). |

### Shared naming table

V1 and V2 will share one naming table across skills, documents, tests, scripts, and concepts. Extending the domain-first direction approved in [#480](https://github.com/dyphn1/Harness-everything/issues/480), it maps each old name to its replacement and notes the conflict it removes. No file is renamed until the owner approves the table. The proposal is in [naming-table.md](skills/naming-table.md).

### Cross-cutting themes and their homes

| Theme | Named home | Linked from |
|---|---|---|
| Cost and model allocation policy | `overview/` | `routing-workflow/`, `multi-agent/`, `predictor/` |
| Memory boundary | `error-learning/` | `state-loop/`, `overview/` |
| Privacy boundary | `overview/` | `observability/`, `predictor/`, `error-learning/` |
| Naming and registry normalization | `skills/` | `doc-governance/`, `engineering/` |
| Git and worktree discipline | `multi-agent/` | `skills/`, `routing-workflow/` |
| Knowledge delivered vs actually used | `skills/` | `error-learning/`, `observability/` |

## 7. Open Questions

Deduplicated from all inputs, excluding items already settled (the solo-review boundary was decided in [#439](https://github.com/dyphn1/Harness-everything/issues/439), and the domain-first naming direction was approved in [#480](https://github.com/dyphn1/Harness-everything/issues/480)):

1. **Naming:** Approve the [naming table](skills/naming-table.md) and the [rollout plan](skills/naming-rollout-plan.md) ([#480](https://github.com/dyphn1/Harness-everything/issues/480))?
2. **`routing-workflow/` — merged steps:** What evidence shows that one combined action satisfied multiple declared workflow obligations?
3. **`predictor/` — prediction target:** Should best-next-action prediction unify skill selection, model selection, workflow advancement, and stopping decisions in one contract?
4. **`error-learning/` — memory:** Where does durable workspace memory sit in the cycle? Should periodic retrospectives keep successful decisions alongside error lessons?
5. **`observability/` — usage tooling:** Should `token-monitor` replace `codeburn` as the authoritative token/cost source, what provides skill statistics, and should AgentsView integration ([#678](https://github.com/dyphn1/Harness-everything/issues/678)–[#681](https://github.com/dyphn1/Harness-everything/issues/681)) continue?
6. **`observability/` & `evaluation/` — phase counting:** What counts as one completed phase task for monthly productivity measurement (especially after replans or partial completion), and what signal should count it now that [#672](https://github.com/dyphn1/Harness-everything/issues/672) blocks counting from **Status**?
7. **`doc-governance/` — upkeep:** What mechanism keeps documents from scattering again?
8. **`engineering/` — tests and releases:** What are the final test classification levels, and how is a behavior change detected?
9. **V1 completion:** Is V1 complete when every gap here is closed or explicitly moved to V2?
10. **`multi-agent/` — work board:** How does the work board move from `v2/` into V1?
11. **Delete or archive:** Confirm whether [security-audit.md](verification-review/security-audit.md), [dense-training.md](predictor/dense-training.md), [doc-workflow-reconciliation.md](doc-workflow-reconciliation.md), and [own-repo-governance-e1-plan-2026-10-25-2139.md](own-repo-governance-e1-plan-2026-10-25-2139.md) are deleted or archived under the rule in Section 5.10.
12. **Citation check:** Locate a primary citation for the design rationale that model attention peaks at the start and end of context before publishing that claim.

## 8. Migration Order

> The owner chose to move the files (step 5) before writing the topic pages (step 3), so [README.md](README.md) already is the topic map.

Moving files too early breaks code and tests that pin current paths (for example, `scripts/repo-contract-sync.js` generates [repository-contract.md](engineering/repository-contract.md), and `scripts/error-map-update.js` reads [error-handling/nodes.yaml](error-learning/handling/nodes.yaml)).

1. **Agree on the naming table** so new pages start with their final terms.
2. **Resolve open decisions** that change the outline structure (delete-or-archive candidates, usage tool status).
3. **Write topic content in place first:** draft each topic's `README.md` and `history.md` under its planned folder while leaving existing referenced files at their current paths.
4. **Update cross-references and entry point:** rewrite [README.md](README.md) (inside `docs/`) as the single topic map once topic pages exist.
5. **Move existing files last:** relocate docs only alongside the code, generator, and test updates for every path with non-zero code references, verified by the repository consistency checks.
6. **Issue cleanup gate:** no GitHub issue is closed until the owner reviews and approves a per-issue disposition list linking each issue to the document section that replaces or tracks it.
