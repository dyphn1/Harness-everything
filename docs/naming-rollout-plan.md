# Naming Rollout Plan

> **Status:** Approved; batches 0 to 7 are implemented. Internal library names, workflow values, skills, agents, capability levels, hooks, core scripts, the predictor and 17 repository scripts have changed; `to-spec`, `self-evolve`, `multi-agent-workspace`, `installer.js`, `sync-openai-plugin.js` and `affected-suites.js` follow in batch 8 with the protected files that name them. The names come from [naming-table.md](naming-table.md); this plan says what changes, in which order, and how each step is checked.

## 1. Goal

Rename skills, agents, hooks, scripts and workflow values once, for V1 and V2 together, without breaking a machine that already has Harness installed.

Every merged pull request that changes behavior is released automatically. Each one must therefore work on its own, and an upgrade must be safe after any of them.

## 2. Scope

| Group | Decision |
|---|---|
| Skills, agents, hooks, scripts | Rename as listed in the naming table |
| Workflow values (`fable-staged` and four others) | Rename; write new values, read old and new |
| `HARNESS_SYSTEM_ONE_*` variables | New `HARNESS_PREDICTOR_*` names; the old ones still work |
| Hook ids (`harness:pre:ledger-lesson` and others) | Rename with the hook; remove the old id during the upgrade |
| Names inside the code: libraries, functions, reason codes, JSON fields | Rename in the batch that owns them |
| `docs/system-one-*.md` and other document names | Rename with the topic move described in the [outline](v1-docs-outline.md), not here |
| Words a user may type, such as "fable" or "zoom out" | Still recognized in prompts |

**Not renamed:**

| Item | Reason |
|---|---|
| Folders and state files on a user's machine, such as `~/.agents/harness-everything/system-one/` and `fable-runs/` | They are addresses, not names people read. Changing them risks losing data and gains nothing |
| Event names and fields already saved in telemetry and observations | Old records must stay comparable with new ones |
| `.agents/harness-everything/errors/` and `E-NNNN` ids | Other repositories already contain them |
| Changelog, benchmark results, recorded evidence, accepted decision records, closed issues | They are history |
| Real model ids passed to a runner | They name a model correctly |

### How the scope was checked

1. Two agents read the code, one for runtime names and one for names stored on a machine. Each row cites a file and line.
2. A separate script scanned every tracked file for old words in values, variables, ids and paths, without using their results.

The two results were compared. The agents found names the script had missed, such as the `FABLE_*` variables and the profile values. The script found files the agents had not covered. Afterwards each of the 197 values found by the script was assigned to one batch or to the "not renamed" list, and none was left over.

Not covered: text built from pieces at run time, and settings that users wrote by hand on other machines. `doctor` has to report the second kind.

## 3. Batches

```mermaid
flowchart LR
  P0["0. Lighter review<br/>for package.json"] --> P1["1. Compatibility<br/>map, alias, doctor, sync"]
  P1 --> P2["2. Internal names"]
  P1 --> P3["3. Workflow values"]
  P3 --> P4["4. Skills and agents"]
  P2 --> P5["5. Hooks and core scripts"]
  P4 --> P5
  P5 --> P6["6. System One to predictor"]
  P5 --> P7["7. Repository scripts"]
  P4 --> P8["8. Protected files"]
  P7 --> P8
  P6 --> P9["9. Tests"]
  P8 --> P9
```

One batch is one pull request. File counts are the number of live files that mention an old name today. They overlap between batches, and they exclude history.

| Batch | Commits | Files | If it goes wrong |
|---|---|--:|---|
| **0. Lighter review** | Take `package.json` out of the strict document review tier; the guard code and policy JSON stay in it | 3–5 | Review is too loose or still blocks |
| **1. Compatibility** | See section 4 | 12 for the `fable-` checks, plus new code | Nothing yet; no name has changed |
| **2. Internal names** | One commit per library: `fable-contracts`, `ledger-match`, `local-errors` with `local-error-source`, `lesson-candidate` | 45 | Tests fail |
| **3. Workflow values** | One commit for all five values, their schema and their readers | 81 | A session in progress cannot be read |
| **4. Skills and agents** | One commit per skill family; `fable-mode` with its agents and profiles is a commit of its own | 35–212 per family | An agent cannot find a skill |
| **5. Hooks and core scripts** | Shared hooks; Codex adapters; Antigravity adapters; core scripts with the OpenCode plugin | 129 + 150 | Hooks stop on installed machines |
| **6. Predictor** | Variables; runtime folder; the 22 `system-one` scripts; visible text | 164 | Settings or training data are not found |
| **7. Repository scripts** | 23 scripts, one commit per group: install and plugins, releases, experience tools, reports and cards | 129 | A maintainer command fails |
| **8. Protected files** | `to-spec`; `self-evolve`; `multi-agent-workspace`; `doc-governance-guard`, `doc-governance-u5`, `errors-sync` and `verify-all` | 126 + 72 | The policy check blocks every pull request |
| **9. Tests** | One commit per topic | 253 | Development only |

`to-spec`, `self-evolve` and `multi-agent-workspace` wait for batch 8 because the document policy check, or a test it protects, names their files by path. That check runs from the base branch, so those paths need the owner's review.

## 4. Batch 1 in detail

| Commit | Content | Done when |
|---|---|---|
| 1. Rename map | One data file of old and new names, shipped inside the entry skill so every host package contains it | A test proves the map matches the naming table and every new name follows the rules |
| 2. Skill alias | An `alias` field in skill metadata; the router and the binding resolver accept old names | A test finds a skill by its old name in the source, Claude Code and Codex layouts |
| 3. Old values | One shared function answers "is this a team workflow?" and replaces every check for a name starting with `fable-`; readers of workflow, profile and memory values accept both forms | No such prefix check is left; a saved state with an old value loads and finishes |
| 4. Variables | The new name is read first, then the old one | Tests cover new only, old only, both, and neither |
| 5. `harness doctor` | V1 gets the command, using the V2 checks; it also reports old names in settings | It changes no file, and it names the command that fixes each problem |
| 6. `plugin-sync` and installer | The installer removes hooks listed in the map under an old name and sets old agent files aside as `.md.replaced`. `plugin-sync` needs no change: it replaces a plugin as a whole, and Codex hooks by their recorded entries | An upgrade from the previous release leaves no duplicate and touches no foreign entry |

## 5. Rules for every commit

1. **Rename a thing and all its live references together.** No commit may leave a broken reference.
2. Use `git mv`, so history stays readable.
3. Regenerate generated files with their own commands; never edit them by hand.
4. Do not change behavior in a rename commit.
5. Never use a blind search and replace. The same word can name two things; for example, `verify-before-claim` is both a skill and a workflow rule.
6. Move `evals/<skill>/` with its skill, and keep `SKILL.md` within 500 tokens after adding the alias.
7. Write commits that change what an agent reads as `refactor` or `feat`, not `docs`, so they are released.

## 6. Checks

| When | Check |
|---|---|
| Each commit | Targeted tests for the changed area, `test:portability`, `test:consistency`, `test:references` |
| Each commit | A search for the old name finds only history, aliases and the rename map |
| Each pull request | The full `verify:all` run, then CI on all three systems |
| Each pull request that touches installed files | Upgrade from the last release, on Windows as well as macOS: hooks run once, skills resolve, `doctor` is clean |
| Batch 4 | Routing evals before and after; a new name must not lower the result |
| Batch 6 | Existing observations and the active model still load, including a model manifest that names an old adapter file |

Stop and reassess when an upgrade check fails, when routing results drop, or when the same kind of leftover name appears in two reviews in a row.

## 7. Riskiest places

| Place | Why a mistake is easy to miss |
|---|---|
| Checks for a name starting with `fable-` | A missed one turns a check off without any error |
| `workflow-gate` and `state-persist` recognize `workflow-disposition.js` by its file name | A missed one stops recognizing the workflow command |
| Model manifests may name `laya_adapter.py`; without a name the code falls back to `cua_adapter.py` | The predictor becomes unavailable, and routing continues without it |
| Saved stage contracts name the agent `fable-verifier`, and the independent review check compares that text | An independent review is no longer recognized |
| `scan.js` checks its own skill by name | The experience scan refuses to run |
| Copies of `observations.js` in two folders | One copy changes, the other does not |
| The old router hook cleanup matches `tier-router.js` by path | An old hook is no longer removed |

## 8. Undo

- A batch is undone by reverting its pull request. Old names still work through the map, so a partial undo stays usable.
- Aliases and old variables stay for at least one major version. Removing them is a separate decision.
- Package entry points that others may load, such as `bootstrap.js` in `package.json`, keep a small file at the old path for the same period.
