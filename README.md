# Harness Everything

**Close the cognition gap between you and your agent.**

[![CI](https://github.com/dyphn1/Harness-everything/actions/workflows/ci.yml/badge.svg)](https://github.com/dyphn1/Harness-everything/actions/workflows/ci.yml)
[![npm version](https://img.shields.io/npm/v/harness-everything)](https://www.npmjs.com/package/harness-everything)
[![GitHub Release](https://img.shields.io/github/v/release/dyphn1/Harness-everything)](https://github.com/dyphn1/Harness-everything/releases)
[![License: Apache-2.0](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](LICENSE)
[![Node.js >=22](https://img.shields.io/badge/node-%3E%3D22-brightgreen)](package.json)

---

## What is Harness?

A model fails when its picture differs from reality, and its own checks share that picture. For example, it assumes a wrong date format and then writes a test that expects the same wrong format. You can widen the gap too, by leaving out a rule of the project that seems obvious to you. Harness exists to close this [cognition gap](docs/overview/README.md) ([terms and sources](docs/overview/sources.md#the-gap-between-a-person-and-an-agent)).

**Harness Everything** (npm package `harness-everything`, command `harness`) runs on your machine next to your AI coding agent. In a session it:

- **shows the agent where it is:** the system, the repository, the current task and lessons from earlier mistakes that fit;
- **suggests a way of working** that fits the size of the request, from a direct answer to a team of agents;
- **asks for proof:** a task is done when its check has run and passed, not when the agent says so;
- **stops or asks you first** before a few actions that cannot be undone or that touch security, on the hosts that allow it.

Not every host supports every part; see [what works where](docs/hosts/platform-capabilities.md).

The design is **minimal rails, maximum freedom**: what must be done is explicit (`MUST` / `SHOULD` / `MAY`), how to do it is up to the agent, and almost all hooks let work continue if they fail. Counters that locked the agent after repeated errors were removed ([#394](https://github.com/dyphn1/Harness-everything/issues/394)).

---

## Quick Start

**Requirements:** Git and Node.js `>=22` (Node.js 24 is the primary dev/CI runtime; see [docs/engineering/repository-contract.md](docs/engineering/repository-contract.md) for Windows subprocess runtime notes).

### Choose one way to install

| You use | Do this |
| --- | --- |
| Claude Code, for all your projects | `npx harness-everything install --claude` |
| Claude Code, in one project (with hooks) | `npm install -g harness-everything`, then `harness install --claude --local` in that project (`npx` skips Claude hooks because npm can delete the npx cache) |
| Codex, Cursor, Copilot, Continue or Hermes, in one project | `npx harness-everything install --codex --local` in that project, with the name of your host. In a terminal, `install` alone shows a menu; elsewhere it takes the hosts that the project already uses, or Claude Code (skills only from `npx`) |
| Codex, for all your projects | `npx harness-everything install --codex`, then open `/hooks` in Codex and trust one copy of the hooks, not both. After an update that changes the hooks, trust them again |
| Antigravity | `npx harness-everything install --agy` |
| OpenCode V2 | `npx harness-everything install --opencode` ([OpenCode](docs/hosts/opencode.md)) |
| One skill only, for the hosts that this project already uses | `npx harness-everything add <skill>`; without a name it lists them |

Use only one way for each host. With two, every hook runs twice. Run `harness update` and start a new session after updating. The path install → verify-install → uninstall is tested on Linux, Windows and macOS.

```bash
# macOS, Linux, Git Bash (for Claude Code hooks: use the plugin, or npm install -g harness-everything && harness install --claude --local)
npx harness-everything install --codex --local
npx harness-everything verify-install
```

```powershell
# Windows PowerShell: use npx.cmd
npx.cmd harness-everything install --codex --local
npx.cmd harness-everything verify-install
```

To type `harness` instead of `npx harness-everything`, run `npm install -g harness-everything`. On Windows, read the Markdown files of Harness as UTF-8: `Get-Content -Encoding UTF8 -Raw <path>`. [Which host supports what](docs/hosts/platform-capabilities.md).

### Update or repair Harness

Run `harness update` in the project. With npm, use `npx harness-everything update` or `npx.cmd harness-everything update` in Windows PowerShell. Use `--dry-run` to see the plan first.

Harness checks installed plugins and rules in your home folder and the current project. Use `--host codex` to select one host. An explicit host can install a missing plugin. Open `/hooks` in Codex to trust one set of hooks.

For Cursor, Copilot, Continue and Hermes, the updater keeps the installed skill selection. It asks for approval before replacing changed skill trees and prints the backup paths. For a specific scope, use `harness update --host cursor --local` or `--global`. Review the plan before passing `--yes` in a script.

For Claude Code, Harness checks the user plugin, lists old Harness hooks in the home and project settings, and asks before removing them. It verifies the enabled plugin and its hook files first. Start a fresh Claude Code session after updating. Repeat in other projects with old hooks.

### After install: what next

- On hosts with lifecycle hooks, your next non-trivial prompt should show a `### 🚦 Harness Status` block (`Current`, `Read / Evidence`, `Next`) — no extra command needed.
- On hookless hosts, or to preview routing, run `harness next "<your task>"` (`npx harness-everything next "<your task>"` without a global install) to print the kernel routing recommendation for that prompt.
- For routing, workflows, and host details, follow the existing newcomer flow in [docs/README.md](docs/README.md).

### Commands

`harness --help` lists all commands, and `harness <command> --help` explains one.

| Command | What it is for |
| --- | --- |
| `install`, `verify-install`, `uninstall` | Install a user plugin or project rules and skills, check files, remove direct installs |
| `update` | Check and repair installed hosts and migrate old Claude Code hooks |
| `plugin-sync` | Update the plugin in Claude Code, Codex and Antigravity |
| `codex-hooks` | Install, check or remove Codex user hooks when plugin hooks do not run. Trust only one set in `/hooks` |
| `self-regression`, `test` | Run the Harness tests in a clone of this repository |
| `doctor` | Look for known problems with hooks and versions |
| [`sense`](docs/hosts/sense.md) | Show what Harness knows about this place: system, host, repository, lessons |
| `next "<task>"` | Show the suggested way of working for a task |
| `exp list` | List the lessons that agents receive here |
| `board` | Work cards with a boundary and a check for each part of a task |
| `verify -- <command>` | Run a check and record its result |
| `worktree`, `dispatch`, `report` | Give a part of the work to another agent and collect its report |
| `push`, `pr-wait`, `wait`, `ps` | Push the branch, wait for the checks or a job, find a process. `push` first runs the package script `push:gate`; **without that script it pushes without running any test**. Changes to tracked files without a commit always stop it; with the script, new files that Git does not know stop it too |

### Uninstall

Use the host’s plugin manager for user plugins. The commands below remove direct installs.

```bash
npx harness-everything uninstall            # asks what to remove
npx harness-everything uninstall --local --skills -y
npx harness-everything uninstall --global --skills   # only your home folder
```

- **In your project:** the installer writes files for the hosts you choose, such as `.claude/` or `AGENTS.md`. Git shows them as new or changed; commit them or not, as you like. The state of Harness, and the skills and agents that it copied for Claude Code, are kept out of git through `.git/info/exclude`, on this machine only.
- **In your home folder:** the state of each session is in `~/.agents/harness-everything/`. With `--global`, the files for the hosts are there too.
- **Uninstall keeps** your own content in shared files, and the lessons and settings of the project in `.harness/`.
- **Where your own content is.** An update and an uninstall leave these alone:

  | Content | Place |
  | --- | --- |
  | Error ledger and document settings of the project | `.agents/harness-everything/` |
  | Lessons of the project | `.harness/experiences/` |
  | Skills that the agent wrote for the project | `.claude/harness-everything/skills/generated/` |
  | Your own lessons and work boards | `~/.harness/` |

  The folder of a shipped skill, such as `.claude/skills/tdd/`, is replaced as a whole by an update.
- Versions up to 1.28.0 delete `.harness/` with the lessons in it. Update before you uninstall.

---

## Core Capabilities & How It Works

Harness separates **what** obligations must hold from **how** the agent implements them:

- **Kernel & Tier Routing ([docs/routing-workflow/routing.md](docs/routing-workflow/routing.md)):** Classifies task scope into Tiers 1–3, injects baseline `MUST` invariants, and composes ordered requirement steps. Active-step skill/reference bindings are disclosed only when needed and must resolve before the step passes.
- **Workflow Runtime & Status Contract ([docs/routing-workflow/workflow-runtime.md](docs/routing-workflow/workflow-runtime.md)):** Enforces objective evidence before completion claims, worktree isolation disposition before Tier-3/team broad mutations, and a scannable `### 🚦 Harness Status` block (`Current`, `Read / Evidence`, `Next`, optional `Risk / Blocked`).
- **Hooks, Action Gate & Scope Guard ([docs/overview/architecture.md](docs/overview/architecture.md)):** On hook-capable hosts, pre/post-tool and stop handlers observe state, guard dangerous actions via [docs/hooks-safety/enforcement-locks.md](docs/hooks-safety/enforcement-locks.md), and diff `git status` across subagent bursts.
- **Session Memory & Self-Evolve ([docs/error-learning/reflection.md](docs/error-learning/reflection.md)):** Stateful integrations log WAL session state and promote validated root-cause lessons into workspace rules or dynamic skills.
- **Experimental predictor ([docs/predictor/routing.md](docs/predictor/routing.md)):** Off by default (`HARNESS_PREDICTOR_MODE=off`; the old names `HARNESS_SYSTEM_ONE_*` still work); kept experimental until a Harness-trained checkpoint passes Phase 4 gates.

---

## Supported Platforms

One host can expose multiple Harness surfaces (advisory rules/skills vs. native plugins/hooks). The single canonical source of truth for all capability claims and evidence boundaries is **[docs/hosts/platform-capabilities.md](docs/hosts/platform-capabilities.md)** and **[docs/hosts/platform-compatibility.json](docs/hosts/platform-compatibility.json)**.

| Platform / Surface | Integration | Status | Target Paths & Evidence Boundary |
|---|---|---|---|
| **Claude Code** | Native Hooks & Plugin | Verified within documented scope | `.claude/skills/`, `~/.claude/skills/`, `.claude/settings.json` — package & deterministic mechanism verified; native lifecycle hooks (`PreToolUse`, `PostToolUse`, `SessionStart`, `UserPromptSubmit`, `Stop`). |
| **Codex** | Plugin / Skills / Compat Hooks | Partial | General installer: `AGENTS.md` + `.agents/skills/` (`~/.agents/skills/`). **Codex / local OpenAI plugin**: `.agents/plugins/marketplace.json` → `plugins/harness-everything/` ([docs/hosts/openai-plugin.md](docs/hosts/openai-plugin.md)). User-hook compatibility (`UserPromptSubmit`, `Stop`) is live-evidenced on Windows CLI; native plugin mounting remains unverified. **Public OpenAI Skills-only** artifact excludes local `.codex-plugin` lifecycle hooks. |
| **Antigravity (AGY)** | Plugin / Hooks | Partial | `.agents/plugins/harness-everything/`, `~/.gemini/config/plugins/harness-everything/` — partial macOS/Windows live-host evidence, plus Linux CLI `1.5.21` loader-only evidence (project-only probe stopped at authentication, no lifecycle events); `PostToolUse` shell outcomes remain host-limited. |
| **OpenCode V2** | Native Plugin | Partial | `.opencode/plugins/harness-enforcement.js` (`.mjs` ignored, #127) — **V2 plugin API only** (1.x / V1 unsupported, #453). Partial `2.1.4` / `2.4.1` macOS long-lived server evidence. |
| **Cursor** | Advisory / Skills | Unverified | `.cursorrules`, `.cursor/skills/`, `~/.agents/skills/` — installer/package checked; live Cursor session unverified. |
| **GitHub Copilot** | Advisory / Skills | Unverified | `.github/copilot-instructions.md`, `.github/skills/`, `~/.agents/skills/` — paths checked; live session unverified. |
| **Continue.dev** | Advisory / Candidate Skills | Unverified | `.continue/rules/harness.md`, `.continue/skills/`, `~/.continue/skills/` — rules documented; standalone `SKILL.md` discovery is `Unknown`. |
| **Hermes Agent** | Advisory / Skills | Unverified | `.hermes.md`, `.agents/skills/`, `~/.hermes/skills/` — paths checked; project loading subject to Hermes trust. |

<details><summary>Old evidence for OpenCode V1 (unsupported)</summary>

**OpenCode V1 historical boundary:** The retained artifact at [benchmarks/results/live-host/opencode-2026-09-16/README.md](benchmarks/results/live-host/opencode-2026-09-16/README.md) documents project-scope `.js` loading and edit/verification state on OpenCode 1.18.31 (macOS). It is historical/unsupported V1 evidence only: the final snapshot is post-reset, the old hard-lock was an interactive observation with no retained blocked-tool trace, and reflection was operator-seeded. Global scope, npm-package installation, and other host versions remain unverified.

</details>

---

## Evidence & Benchmarks

The main question is whether Harness helps with real work from one month to the next ([monthly comparison](docs/evaluation/monthly-comparison.md); not yet made). Paired runs support it when a claim is about a cause ([evaluation](docs/evaluation/README.md)).

Harness separates claims into four distinct evidence layers ([VERIFICATION.md](VERIFICATION.md)):

1. **Package:** Manifests, skill token budgets (`<= 500` tokens), dead-link checks, and file-layout parity (`npm run test:consistency`).
2. **Deterministic Mechanism:** Real subprocess and hook-contract tests (`npm test`, `npm run test:mechanism`, `npm run verify:all`).
3. **Live Host:** Preserved real-host session logs under `benchmarks/results/live-host/` (never inferred from mechanism tests).
4. **Behavioral:** Paired vanilla-vs-Harness LLM evaluations under [BENCHMARK_SOP.md](BENCHMARK_SOP.md) and [behavioral-evals/README.md](behavioral-evals/README.md).

Paired behavioral A/B benchmark results are tracked in **[benchmarks/README.md](benchmarks/README.md)** and issues [#71](https://github.com/dyphn1/Harness-everything/issues/71) / [#83](https://github.com/dyphn1/Harness-everything/issues/83) / [#578](https://github.com/dyphn1/Harness-everything/issues/578). Until recorded with exported session logs, no behavioral effectiveness claim is presented as established.

---

## Documentation & Contributing

- **Documentation Portal:** [docs/README.md](docs/README.md) — Topic map of architecture, routing, governance and host docs.
- **Public Roadmap:** [ROADMAP.md](ROADMAP.md) — Maturity levels and tracked GitHub issues.
- **Contributing:** [CONTRIBUTING.md](CONTRIBUTING.md) | **Releasing:** [RELEASING.md](RELEASING.md)
- **Security & Privacy:** [SECURITY.md](SECURITY.md) | [PRIVACY.md](PRIVACY.md)
- **Support & License:** [SUPPORT.md](SUPPORT.md) | [Apache-2.0 License](LICENSE)
