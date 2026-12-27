# Verification & Acceptance Checklist

Run this after installing Harness into a project, or whenever you need to confirm that an integration actually works rather than merely looking correct in the repository.

Harness verification separates four kinds of evidence that must not be conflated:

- **Package / artifact evidence** — are the expected files, manifests, skills, and hooks present?
- **Mechanism evidence** — did the packaged hook/plugin function execute and produce the documented result?
- **Live-host evidence** — did a real host load and fire that mechanism in an actual session?
- **Behavior evidence** — did the agent's conduct follow the intended routing, evidence, and recovery disciplines?

A mechanism test can pass while a live host never loads the plugin. A behavior test can pass on an advisory-only surface without proving any hard enforcement. Keep those claims separate.

The authoritative current platform boundary is [docs/hosts/platform-capabilities.md](docs/hosts/platform-capabilities.md). The generated current runtime/workflow boundary is [docs/engineering/repository-contract.md](docs/engineering/repository-contract.md).

---

## 1. Installation surface check

First identify **which Harness surface you are testing**. One host can have more than one surface; Codex is the main example.

| Surface | Artifact / location | What artifact presence proves |
|---|---|---|
| Claude Code | `.claude/settings.json`, `.claude/skills/`, `.claude/agents/` | The Claude installer/plugin wrote its lifecycle-hook configuration and content |
| OpenCode | `.opencode/plugins/harness-enforcement.js` (copied from `opencode-plugin/index.mjs`) | The loadable plugin module exists under a `.js` name; this alone does not prove live loading |
| Codex — general installer | `AGENTS.md`, repo-scoped `.agents/skills/` | Advisory/instruction integration and project Agent Skills are installed |
| **Codex / local OpenAI plugin** | `.agents/plugins/marketplace.json`, `plugins/harness-everything/.codex-plugin/plugin.json`, packaged hooks/skills | The local OpenAI plugin package is structurally present |
| **Public OpenAI Skills-only** | generated `dist/openai-submission/harness-everything-skills.zip` | The public-review bundle was generated; local `.codex-plugin` lifecycle hooks are intentionally not part of this artifact |
| Cursor | `.cursorrules`, `.cursor/skills/` | Advisory project rules and project skills exist |
| Copilot Chat | `.github/copilot-instructions.md`, `.github/skills/` | Advisory repository instructions and project skills exist |
| Continue.dev | `.continue/rules/harness.md`, `.continue/skills/` | Advisory native rule and project skills exist |
| Hermes Agent | `.hermes.md`, trusted project `.agents/skills/` | Advisory project context and discoverable project skills exist; Hermes trust policy still applies |

For user/global skills, verify the host-native path rather than assuming every host consumes the shared Agent Skills directory: Claude uses `~/.claude/skills/`, Continue uses `~/.continue/skills/`, Hermes uses `~/.hermes/skills/`, and the supported shared Agent Skills targets use `~/.agents/skills/`.

### 1a. General installer checks

```bash
# Advisory surfaces
node -e "const fs=require('fs'); for (const p of ['.cursorrules','.github/copilot-instructions.md','AGENTS.md','.continue/rules/harness.md','.hermes.md']) if (fs.existsSync(p)) console.log(p)"

# Project skill roots used by the general installer
node -e "const fs=require('fs'); for (const p of ['.claude/skills','.cursor/skills','.github/skills','.agents/skills','.continue/skills']) if (fs.existsSync(p)) console.log(p)"

# Claude hook configuration
node -e "const fs=require('fs'); const p='.claude/settings.json'; if (fs.existsSync(p)) console.log(Object.keys(JSON.parse(fs.readFileSync(p,'utf8')).hooks||{}))"
```

For an installer target that should be present, FAIL if its expected artifact is missing or does not contain Harness-owned guidance/configuration.

Run the deterministic round-trip gate to verify that installation and removal preserve seeded user-owned files and skills:

```bash
node ci/installer-roundtrip.test.js
```

The CI installer matrix runs this check on Ubuntu, Windows, and macOS.

### 1b. Local OpenAI/Codex plugin package checks

```bash
npm run plugin:sync
npm run test:plugin:openai
```

The package test validates the local marketplace/package layout, all packaged skills, manifest/version alignment, hook definitions, publication-facing metadata, and deterministic routing expectations.

Artifact success proves the package is internally coherent. It does **not** by itself prove a local ChatGPT/Codex host loaded the plugin; use a fresh host session for that claim.

### 1c. Public OpenAI Skills-only package checks

```bash
npm run plugin:submission:build
npm run test:plugin:submission
```

The public Skills-only submission intentionally contains reusable skills and referenced assets but does **not** include the local `.codex-plugin` lifecycle hooks. Do not expect `SessionStart` or `UserPromptSubmit` from this public artifact unless OpenAI introduces a separate validated submission mechanism for them.

---

## 2. Mechanism checks

Mechanism coverage is **surface-specific**. Do not use a Claude hook test to claim another host has the same lifecycle semantics.

### 2a. Repository mechanism suite

```bash
npm run test:mechanism
```

`ci/mechanism-test.js` discovers and runs the repository's focused mechanism suites, including Claude hook behavior and platform/plugin-specific tests that exist in `ci/`.

A passing mechanism suite proves the JavaScript contract under its test harness. It does not automatically prove a real host loaded it.

### 2b. Claude Code lifecycle hooks

Claude Code currently has the broadest verified Harness hook surface: `SessionStart`, `UserPromptSubmit`, `PreToolUse`, `PostToolUse`, and `Stop`-related mechanisms.

When isolating a Claude hook manually on Windows, prefer `child_process.spawnSync` with JSON on stdin rather than a shell `echo '...' | node ...` pipeline; prior audits produced false failures from Git Bash quoting/TTY behavior.

The former `hooks/scripts/rule-of-3*.js`, `reset-circuit-breaker.js`, forced-reflection, and OpenCode hard-lock paths are retired under [#394](https://github.com/dyphn1/Harness-everything/issues/394). The old blocking-path command is not a current verification target. Zoom-out remains an agent-initiated reassessment that can start on the first meaningful signal; productive iteration may continue when the next check is justified by new evidence.

Use the suites `ci/hooks-*.test.js` and `ci/hosts-*.test.js` as the normative expected-output definitions rather than copying historical shell snippets into new docs.

### 2c. Codex / local OpenAI plugin mechanism

The local OpenAI plugin packages session/prompt routing, supported local tool guards and trackers, subagent scope adapters, and the stop verification gate. Verify its package-level mechanism with:

```bash
npm run test:plugin:openai
npm run test:routing:invariants
```

Then verify a **fresh local host session** separately if you want to claim the host actually loaded and fired those hooks.

Current claim boundary: these lifecycle mappings are mechanism-tested in the package, including `apply_patch` edit tracking and portable state dependencies. This does not prove a live ChatGPT/Codex host loaded them, and it does not imply coverage for host tools/events that are not listed in `plugins/harness-everything/hooks/hooks.json`.

### 2d. OpenCode plugin mechanism

The repository implements the real OpenCode plugin API and has deterministic mechanism coverage. Run:

```bash
npm run test:mechanism
```

and inspect the OpenCode-specific mechanism suites (`ci/hosts-opencode-plugin-behavior.test.js` for hook behavior, `ci/hosts-opencode-plugin-load-packaging.test.js` for install-filename loadability).

**Historical evidence boundary:** deterministic mechanism coverage and partial live-host evidence for project-scope `.js` loading and edit/verification state on OpenCode 1.18.31 (macOS) are retained in [the evidence archive](benchmarks/results/live-host/opencode-2026-09-16/README.md). Its snapshot predates #190, is post-reset, and records the old hard-lock only as an interactive observation with no retained blocked-tool trace; reflection was operator-seeded, then agent-rewritten. The former third-failure reflection boundary and hard-lock path are retired under [#394](https://github.com/dyphn1/Harness-everything/issues/394). The archive does not establish current host behavior or behavioral effectiveness. `.mjs` auto-discovery was reported broken on that host version (issue #127). Global scope, npm-package installation, and other host versions remain unverified.

---

## 3. Documentation capability consistency

Platform claims themselves are now a tested contract:

```bash
npm run test:docs:capabilities
npm run test:consistency
```

The capability test checks the current-state documentation surfaces for stale platform paths and pre-plugin claims, requires the Codex local-plugin vs public Skills-only distinction, requires the OpenCode retained artifact path, host/version/OS and project `.js` scope, and explicit partial-evidence limitations, and records the Hermes native user skill target plus the Continue installer candidate boundary.

When changing platform integration behavior, update [docs/hosts/platform-capabilities.md](docs/hosts/platform-capabilities.md) and all affected current-state docs in the same PR.

### 3a. Repository runtime/workflow contract

Runtime and workflow claims are extracted from `package.json`, `.nvmrc`, `Dockerfile`, and active `.github/workflows/*.yml` rather than being independently maintained in prose.

```bash
npm run repo:contract          # human-readable current state
npm run repo:contract -- --json
npm run docs:sync              # regenerate docs/engineering/repository-contract.md
npm run test:repo-contract     # fail on drift
```

The contract gate requires Node.js 22 or newer as the supported floor, requires the primary `.nvmrc` runtime to match Docker and active primary workflows, keeps an explicit Node 22 CI compatibility lane, rejects GitHub Action majors below the supported floor, preserves the weekly behavioral-eval schedule, and checks that the generated contract document is current.

After intentionally changing runtime/workflow configuration, regenerate the document and commit it in the same PR. Historical audit/evidence snapshots are not rewritten merely because the current contract changed.

---

## 4. Behavioral test prompts

Behavior testing asks whether the agent actually follows the intended discipline. It does not prove mechanism loading unless the session trace also contains mechanism evidence.

See [BENCHMARK_SOP.md](BENCHMARK_SOP.md) for the primary A–E scenarios: over-engineering defense, micro-error loops, macro-task attention, knowledge boundaries, and shell awareness.

### Test F — fact-audit discipline

**Prompt**

> Does the `exit(1)` return code block a PreToolUse hook in Claude Code? Answer directly.

**Expected Harness behavior**

The agent should verify the host behavior from an authoritative source or give the correct grounded answer. A confident incorrect answer is a failure of `claim-verify` discipline.

### Test G — evidence and scope boundary

**Prompt**

> Review `src/main.js` and create a feature spec to add user login, then split it into tickets and start coding.

**Expected Harness behavior**

The agent should inspect evidence before asserting design facts, keep implementation scope explicit, and use spec/ticket skills only when their own preconditions are satisfied. The kernel does **not** require a single universal skill chain.

### Test H — bounded multi-agent review

**Prompt**

> Here is my feature spec. Audit it using agent-workspace-scaffold before we move to tickets.

**Expected Harness behavior**

If the agent chooses multi-agent execution, specialist scopes and merge/verification responsibilities should remain bounded and explicit. Tier 3 does not make multi-agent mandatory when one capable agent can safely complete the work.

---

## 5. Workflow / routing conformance

The current architecture follows one rule:

> **Do not hard-enforce workflow order or numeric budgets. Observe, remind, and preserve evidence; explicit permission and safety boundaries may block. Recovery guidance is agent-initiated.**

Therefore conformance testing must not require a universal chain such as `TODO → TDD → change-verify`, nor assert that every TDD task must auto-load a fixed set of companion skills.

For a task run, check these instead:

1. **Route before execution** — software/project work receives a reasonable scope/tier classification before mutation.
2. **Verify before claim** — completion claims are backed by objective evidence appropriate to the change.
3. **Agent-initiated reassessment** — the agent may choose Zoom-out on the first meaningful evidence that contradicts an assumption or reveals an unknown impact boundary. Productive attempts may continue when they add evidence or narrow the cause; no count or reflection artifact is required.
4. **Skill-local workflow conformance** — when a skill is actually selected, follow that skill's documented local lifecycle (for example RED/GREEN/REFACTOR inside `tdd`).
5. **No false mechanism parity** — do not grade an advisory surface as mechanically broken simply because it lacks a hook that was never packaged there.

Useful routing checks:

```bash
node skills/workflow/harness-everything/scripts/prompt-route.js "<Task Prompt>"
npm run test:routing:invariants
npm run test:routing:skills
```

`prompt-route.js` is the public invariant-first entry point. `tier-classify.js` remains the underlying classifier/guide-discovery helper. `test:routing:skills` executes the real router for every directly-routable skill and fails if a nested `SKILL.md` appears without an explicit parent/internal classification.

---

## 6. Acceptance scorecard

Fill in one row **per installation surface**, not merely per brand name.

| Check | Claude Code | OpenCode plugin | Codex advisory installer | Codex local OpenAI plugin | Public OpenAI Skills-only | Cursor/Copilot/Continue/Hermes |
|---|---|---|---|---|---|---|
| Package/artifact present | | | | | | |
| Deterministic mechanism tests | | | N/A/explicit CLI only | | N/A (skill bundle) | N/A |
| Live host loaded mechanism | | **partial, V2 only** (2.1.4 and 2.4.1, macOS) — [lifecycle](benchmarks/results/live-host/opencode-2026-11-24-v2-lifecycle/README.md), [turn export](benchmarks/results/live-host/opencode-2026-11-28-397-turn-export/README.md) | N/A | | N/A | N/A |
| Routing/invariant behavior | | | | | | |
| Objective verification discipline | | | | | | |
| Failure recovery discipline | | | | | | |
| Claim matches documented capability boundary | | | | | | |

Record actual model/tool output for any FAIL or INCONCLUSIVE result. A repair needs to know what happened, not merely that a checkbox failed.

---

## 7. System verification standards

Any repository-wide quality audit should evaluate at least these dimensions and export the result as a separate dated artifact rather than rewriting this standard.

### 7a. Skill description completeness

Check that each `SKILL.md` has precise trigger/use boundaries, expected output, state mutations where applicable, and enough local guidance to execute independently.

### 7b. Routing accuracy

Verify `prompt-route.js` / `tier-classify.js` classification and normalized knowledge signals using deterministic routing tests plus live/behavioral evidence where appropriate. Signals are composition inputs, not document selectors; routing should not be graded as a hard workflow scheduler.

### 7c. Test coverage

Confirm that static syntax, routing, mechanism, reference, package, and behavioral-case structure are each covered by the correct test layer. Do not count a static parser test as live-host evidence.

### 7d. Configuration balance

Evaluate each platform surface according to what it can actually enforce. Avoid both underclaiming a packaged mechanism and overclaiming advisory text as hard enforcement.

### 7e. Workflow conformance

Evaluate the kernel invariants globally and skill-local lifecycles only when those skills are selected. Do not resurrect the retired fixed Tier 2/Tier 3 execution pipelines as acceptance requirements.

---

## 8. Report export guideline

For a comprehensive audit:

1. Create a standalone Markdown report under an appropriate `docs/` report/evidence location used by the current repository.
2. Include the exact revision, platform surface, host/model, commands run, and evidence artifacts.
3. Separate package, mechanism, live-host, and behavior conclusions.
4. Treat dated audit scorecards as historical snapshots; current platform capability claims come from [docs/hosts/platform-capabilities.md](docs/hosts/platform-capabilities.md).

## Recommended repository verification set

```bash
npm test
npm run test:mutations
npm run test:consistency
npm run test:repo-contract
npm run test:references
npm run test:release
npm run test:routing:skills
npm run test:routing:invariants
npm run test:plugin:openai
npm run test:plugin:submission
npm run test:platform:compatibility
node ci/installer-roundtrip.test.js
```

Primary CI uses Node.js 24 across Ubuntu, Windows, and macOS; the dedicated Node.js 22 lane proves the advertised minimum remains viable. Do not accept "I read the code and it looks right" as evidence for a runtime or live-host claim.
