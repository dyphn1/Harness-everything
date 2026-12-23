# Skill Registry (Full Activation Map)

## 5. Skill Registry (Full Activation Map)
Every skill in this repository is reachable from this router. If a task matches a trigger below and the skill is not yet loaded, load it.

| Skill | Layer | Activated when |
| :--- | :--- | :--- |
| `harness-everything` | Entry point | New software request with no skill indicated; emits the tier checkpoint. |
| `cognition-apply` | Foundation | Always, before any action (§1). |
| `todo-track` | Foundation | Every Tier 2/3 task — the base execution loop (§1). |
| `environment-sense` | Foundation | Session start / `[Discover]` phase, before running shell commands. |
| `team-run/command-safety` | Always-on discipline | Every tier: flagging problems, batching warnings, find-and-replace edits (§1). |
| `claim-verify` | Always-on discipline | Before asserting external-system behavior or unmeasured numbers (§1). |
| `git-commit` | Tier 1 | Commit creation and conventional commit verification. |
| `branch-finish` | Git | Prepare a branch for handoff using status, test, synchronization, and pull-request evidence while respecting existing authorization. |
| `commit-rewrite` | Tier 1 | History rewriting and commit cleanup. |
| `tdd` | Tier 2 | Feature/bugfix development (Red-Green-Refactor). |
| `worktree-isolate` | Tier 2 | Isolating feature work on a busy repository. |
| `plan-challenge` | Tier 2 | User asks to be grilled on a plan (pure Q&A). |
| `architecture-improve` | Tier 2 | Deep architectural analysis / refactor planning. |
| `agent-evaluate` | Tier 2 | Scoring, stress testing, benchmark comparison. |
| `code-review` | Tier 2 | Explicit review requests of a PR/diff/finished implementation: correctness, contract, and negative-path findings with evidence tiers, read-only by default — not threat modeling (`security-review`), plan interrogation (`plan-challenge`), or gate running (`change-verify`). |
| `browser-qa` | Optional verification | Browser UI checks for runnable pages/apps that record observed actions, outcomes, and console errors; if browser tools are unavailable, record the capability gap and mark browser evidence unchecked. |
| `review-resolve` | Tier 2 | Dispositioning comments from an existing review, verifying accepted fixes, and recording outcomes; explicit commits remain with `git-commit`. |
| `change-verify` | Tier 2/3 gate | Before declaring done or creating a PR. |
| `security-review` | Tier 2/3 gate | Changes touching auth, input handling, secrets, network boundaries. |
| `team-run` | Tier 3 | v3 staged planning, named-agent delegation, model selection, failable gates, and cold review. |
| `team-stage-check` | Tier 3 | Risk control paired with team-run. |
| `team-run/profile-light` | Tier 3 (opt-in) | User explicitly asks for staged execution on Haiku for bulk mechanical work. |
| `team-run/profile-standard` | Tier 3 (opt-in) | User explicitly asks for staged execution on Sonnet for bounded reasoning or synthesis. |
| `team-run/profile-deep` | Tier 3 (opt-in) | User explicitly asks for staged execution on Opus for orchestration or high-stakes architecture. |
| `agent-workspace-scaffold` | Tier 3 | Scaffolding a multi-agent workspace and selecting bounded specialists. |
| `repo-docs-write` | Tier 3 | Creating project-level documentation. |
| `plan-docs-challenge` | Tier 3 | Documenting decisions (ADR / CONTEXT) before large designs. |
| `spec-write` | Tier 2/3 (advisory, never a gate) | Synthesizing the (already-settled) conversation into whichever doc shape fits — feature spec, CLI/API reference, schema doc, or dev doc — published to this repo's issue tracker. Explicit-invoke only — never auto-executed. |
| `ticket-split` | Tier 2/3 (advisory, never a gate) | Breaking a `spec-write` feature spec (or an already-settled plan/conversation) into tracer-bullet tickets with declared blocking edges. Reuses `spec-write`'s own `check-project-docs.js` gate — never a second setup interview. Explicit-invoke only — never auto-executed. |
| `approach-reassess` | Diagnosis | Agent-initiated reassessment when evidence undermines an assumption, exposes an unknown impact boundary, or the user asks for it. |
| `failure-diagnose` | Diagnosis | A failure, flaky result, or unexplained behavior whose root cause is unknown: reproduce, isolate, confirm with evidence; a known fix goes to `tdd`. |
| `idea-explore` | Design | Exploring options for an open idea against user constraints; hand an agreed direction to `spec-write`, an existing plan challenge to `plan-challenge`. |
| `plan-implement` | Execution | An already-approved plan or approved tickets to execute in dependency-ordered slices, each verified before the next; milestone tracking goes to `todo-track`, and spec-to-ticket work to `ticket-split`. |
| `experience-review` | Evolution | Capture verified reusable lessons or major breakthroughs (§4). |
| `experience-bootstrap` | Error ledger | Inventory local lessons for an existing repository and promote only owner-approved entries. |
| `skill-find` | Meta | No static/generated/already-installed skill covers the user's need (checked live via `npx skills list`, not manifest-cached) — searches skills.sh/`npx skills` and, only with explicit approval, applies it ephemerally via a self-expiring OS-temp cache (`<skills-repo-root>/skills/skill-authoring/skill-find/scripts/use-skill.js`, the default — zero persistent footprint) or, only if the user wants to keep it, installs via `npx skills add` (the rare exception). Deliberately not manifest-tracked or router-auto-surfaced like `experience-review`'s `generated[]` — third-party content isn't lifecycle-owned by Harness the way self-authored skills are. |
| `skill-style-apply` | Meta | Authoring or modifying any SKILL.md in this repository — the terse Skill Contract format spec. |
| `skill-write` | Meta | Creating a new skill from scratch, auditing/refactoring an existing SKILL.md, or `experience-review`'s dynamic skill generation step (§4) — the fuller authoring, quality-checklist, and testing workflow built on `skill-style-apply`. |

(`ci/` is internal CI for the router itself — run `node ci/runner.js` after modifying `tier-classify.js`; it is not a routable skill. Likewise `scripts/install-repair.js` in this skill is infrastructure, invoked during `[Discover]` per §1.)
