# Shared Naming Table

> **Status:** Approved. The [rollout](naming-rollout-plan.md) has renamed the workflow values, four internal libraries, all renamed skills, the agents, the capability levels, the hooks, the core scripts, the predictor, the repository scripts and the test files.

V1 and V2 use the same names. This table lists each current name, its replacement and the reason. It extends the direction approved in [#480](https://github.com/dyphn1/Harness-everything/issues/480).

## 1. Rules

1. **Noun first, then action:** `<noun>-<action>`, for example `claim-verify`. Add a second noun only when one is not enough: `card-write-set-check`.
2. **Keep names everyone knows,** such as `tdd` and `code-review`. A model already understands them.
3. **No model or vendor names for concepts.** A host name is allowed only on a file that adapts Harness to that host, and it comes first: `codex-prompt-route`.
4. **One concept, one name.** Do not add synonyms.
5. **Say what it does, not how it feels.** No metaphors, issue numbers or slice codes.
6. **Match the strength.** `gate` and `guard` may stop an action; `remind` never does; `check` reports a result.
7. **Things are nouns.** Roles, artifacts, capability levels and shared modules need no action.

## 2. Concepts

| Concept | Name | Replaces |
|---|---|---|
| Recognizing the environment at the start | `sense` | environment detection, bootstrap checks |
| A lesson with the place where it applies | `experience` | error ledger, lesson |
| A lesson not approved yet | `experience-draft` | local error candidate |
| Where a lesson applies (machine, host or repository) | `address` | ledger `match` |
| Proof recorded by a tool; a review finding needs one too | `witness` | evidence, verification claim |
| The whole picture of a task | `board` | workflow plan, packet directory |
| One piece of work on the board | `card` | packet |
| Work done by one agent | `solo` | single-agent workflows |
| Work done in stages by several agents | `team` | Fable |
| Roles | `coordinator`, `advisor`, `tester`, `worker`, `reviewer` | Fable orchestrator, workers and verifier |
| Capability levels | `deep`, `standard`, `light` | opus, sonnet and haiku profiles |
| Local model that suggests the next step | `predictor` | System One |

**Status**, tier and workflow keep their names. `board` means only the work board; the way of working is `solo` or `team`.

### Workflow values

| Now | New |
|---|---|
| `direct-single` | `solo-direct` |
| `iterative-single` | `solo-iterate` |
| `fable-staged` | `team-staged` |
| `fable-parallel` | `team-parallel` |
| `fable-multi-agent-workspace` | `team-workspace` |

## 3. Skills

| Now | New | Reason |
|---|---|---|
| `harness-everything` | *(keep)* | Product name and entry point |
| `tdd` | *(keep)* | Widely known |
| `code-review` | *(keep)* | Widely known |
| `security-review` | *(keep)* | Widely known |
| `git-commit` | *(keep)* | Already noun-action |
| `browser-qa` | *(keep)* | Widely known |
| `fable-mode` | `team-run` | Shares its name with a model |
| `fable-discipline` | `team-stage-check` | Shares its name with a model; checks each stage and never blocks |
| `environment-detection` | `environment-sense` | Shared V2 term |
| `error-ledger-bootstrap` | `experience-bootstrap` | Shared V2 term |
| `self-evolve` | `experience-review` | Reads like the whole project's theme; the skill is the periodic review |
| `zoom-out` | `approach-reassess` | Metaphor; does not say what it does |
| `grill-me` | `plan-challenge` | Metaphor; does not say what it does |
| `grill-with-docs` | `plan-docs-challenge` | Metaphor; differs from the previous one by checking and updating the project documents |
| `ideate` | `idea-explore` | No object |
| `diagnose` | `failure-diagnose` | No object |
| `to-spec` | `spec-write` | Starts with a preposition |
| `to-tickets` | `ticket-split` | Starts with a preposition |
| `implement-plan` | `plan-implement` | Verb first |
| `todo-driven-workflow` | `todo-track` | Uses "workflow" for something that is not a routed workflow |
| `verification-loop` | `change-verify` | Too close to `verify-before-claim` |
| `verify-before-claim` | `claim-verify` | Too close to `verification-loop` |
| `receive-review` | `review-resolve` | Verb first |
| `eval-harness` | `agent-evaluate` | Uses "harness" for a different thing |
| `finish-branch` | `branch-finish` | Verb first |
| `rewrite-commits` | `commit-rewrite` | Verb first |
| `using-git-worktrees` | `worktree-isolate` | Gerund first |
| `repo-docs` | `repo-docs-write` | No action |
| `improve-codebase-architecture` | `architecture-improve` | Verb first; long |
| `find-skills` | `skill-find` | Verb first |
| `skill-creator` | `skill-write` | Too close to `skill-style`; it also audits and refactors |
| `skill-style` | `skill-style-apply` | No action |
| `install-cognitive-os` | `cognition-apply` | Installs nothing by default; it applies the policy |
| `multi-agent-workspace` | `agent-workspace-scaffold` | No action |

### Capability levels and nested references

| Now | New | Reason |
|---|---|---|
| `fable-mode/fable-opus` | `profile-deep` | Shares its name with a model |
| `fable-mode/fable-sonnet` | `profile-standard` | Shares its name with a model |
| `fable-mode/fable-haiku` | `profile-light` | Shares its name with a model |
| `fable-mode/execution-guardrails` | `command-safety` | Reference text, so a noun |

### Agents

| Now | New | Reason |
|---|---|---|
| `fable-orchestrator` | `coordinator` | Shares its name with a model |
| `fable-verifier` | `reviewer` | Shares its name with a model |
| `fable-worker-sonnet` | `worker-standard` | Shares its name with models |
| `fable-worker-haiku` | `worker-light` | Shares its name with models |

## 4. Hooks

Files in `hooks/scripts/`, without `.js`.

| Now | New | What it does, or why it changes |
|---|---|---|
| `action-gate` | *(keep)* | Stops irreversible or sensitive actions |
| `subagent-scope-guard` | `subagent-scope-check` | Compares a subagent's changes with its scope; advisory |
| `context-compact` | `change-size-remind` | Reminds when uncommitted changes grow large; it never compacts anything |
| `boundary-guard` | `context-read-remind` | Reminds about oversized reads and noisy searches; never blocks |
| `depth-guard` | `file-overwrite-remind` | Reminds before overwriting a file that was not read |
| `atomic-commit-check` | `commit-atomic-remind` | Reminds after many edits without a commit |
| `contract-test` | `stage-contract-check` | Runtime hook, not a test |
| `ledger-lesson` | `experience-deliver` | Delivers a matching lesson before an action or after a failure |
| `dispatch-reminder` | `dispatch-remind` | Points a launch at the dispatch command |
| `observation-hook` | `observation-record` | Records one observation per turn |
| `state-persist` | `session-state-save` | Saves session state |
| `stop-gate` | `verification-remind` | Reminds; it is not a hard gate |
| `workflow-gate` | `workflow-remind` | Reminds; it is not a gate |
| `workflow-stop-gate` | *(keep)* | Reminds at Stop; on Codex it can hold the turn open once |
| `workflow-disposition` | `workflow-control` | Command for plan, start, step and escape |
| `workflow-mutation-denied` | *(remove)* | Does nothing since #190; confirm no host still registers it |
| `telemetry-adapter` | `skill-telemetry-record` | Records which skills and hooks ran |
| `subagent-start` | `codex-subagent-start` | Host adapter without its host in the name |
| `subagent-stop` | `codex-subagent-stop` | Host adapter without its host in the name |
| `openai-session-start` | `codex-session-start` | One name per host |
| `codex-action-gate-pre` | `codex-action-gate` | Codex adapter, before the tool runs |
| `codex-action-gate-post` | `codex-action-audit` | Codex adapter, after the tool runs |
| `codex-ledger-lesson` | `codex-experience-deliver` | Codex adapter |
| `codex-permission-request` | `codex-permission-audit` | Codex adapter; records the request and never decides it |
| `codex-user-prompt` | `codex-prompt-route` | Codex adapter |
| `agy-session-start` | `antigravity-session-start` | One name per host |
| `agy-pre-invocation` | `antigravity-prompt-route` | One name per host |
| `agy-pre-tool` | `antigravity-tool-guard` | One name per host |
| `agy-post-tool` | `antigravity-tool-record` | One name per host |
| `agy-stop` | `antigravity-stop-gate` | One name per host; it can hold the turn open once |

## 5. Core scripts

Files in the entry skill's `scripts/` folder, without `.js`.

| Now | New | What it does |
|---|---|---|
| `bootstrap` | `session-bootstrap` | Prepares a session |
| `kernel-router` | `prompt-route` | Entry point for routing a prompt |
| `kernel-router-core` | `prompt-route-core` | Internal part of the above |
| `tier-router` | `tier-classify` | Classifies the tier |
| `router-contract` | `route-plan-build` | Builds the route plan |
| `router-contract-core` | `route-plan-build-core` | Internal part of the above |
| `ensemble-policy` | `ensemble-select` | Decides whether an ensemble applies |
| `stage-spec` | `stage-validate` | Validates stage definitions |
| `dispatch` | `worker-dispatch` | Launches a one-shot worker |
| `dispatch-ledger` | `dispatch-experience-load` | Prepares lessons for a dispatched worker |
| `handoff-file` | `handoff-write` | Writes hand-off files |
| `report-writer` | `report-write` | Writes worker reports |
| `verify-gate` | `project-verify` | Runs the project's own checks |
| `self-heal` | `install-repair` | Audits the installation and repairs it, unless run with `--check` |
| `runtime-paths` | *(keep)* | Shared module, not a command |

## 6. Repository scripts

Files in `scripts/`. All `system-one-*` files follow the `predictor` name; `dense` replaces the name of the model behind that scorer.

| Now | New | What it does, or why it changes |
|---|---|---|
| `installer.js` | `harness-install.js` | Installs Harness |
| `verify-install.js` | `install-verify.js` | Checks an installation |
| `verify-all.js` | `gates-run.js` | Runs the local copy of the CI gates |
| `affected-suites.js` | `suite-select.js` | Selects suites for changed paths |
| `ci-change-scope.js` | `change-scope-classify.js` | Classifies a pull request's scope |
| `check-packet-write-set.js` | `card-write-set-check.js` | `packet` becomes `card` |
| `dispatch.js` | `worker-dispatch.js` | Wrapper of the core script |
| `handoff-file.js` | `handoff-write.js` | Wrapper of the core script |
| `report-writer.js` | `report-write.js` | Wrapper of the core script |
| `doc-governance-guard.js` | `docs-policy-check.js` | Reports the document policy verdict |
| `doc-governance-u5.js` | `docs-review-accept.js` | "U5" has no meaning outside its issue |
| `sync-current-docs.js` | `docs-current-sync.js` | Verb first |
| `repository-contract.js` | `repo-contract-sync.js` | Checks and generates the contract |
| `host-rules-sync.js` | *(keep)* | Already noun-action |
| `error-handling-map.js` | `error-map-update.js` | Edits and checks the error map |
| `error-ledger-oracle.js` | `experience-scan-check.js` | Checks a scan report against the ledger |
| `errors-local.js` | `experience-draft-manage.js` | Local, provisional lessons |
| `errors-sync.js` | `experience-index-sync.js` | Regenerates the index |
| `generate-sbom.js` | `sbom-generate.js` | Verb first |
| `sync-release-version.js` | `release-version-sync.js` | Verb first |
| `plugin-sync.js` | *(keep)* | Already noun-action |
| `plugin-sync.sh` | *(keep)* | Already noun-action |
| `plugin-sync.ps1` | *(keep)* | Already noun-action |
| `sync-openai-plugin.js` | `host-plugin-generate.js` | Generates the shared Codex and Antigravity package |
| `stage-host-plugin.js` | `host-plugin-stage.js` | Verb first |
| `publish-host-plugin-dist.js` | `host-plugin-publish.js` | Verb first |
| `stage-claude-plugin.js` | `claude-plugin-stage.js` | Verb first |
| `validate-claude-plugin.js` | `claude-plugin-validate.js` | Verb first |
| `build-openai-submission.js` | `openai-submission-build.js` | Verb first |
| `codex-hooks-compat.js` | `codex-hooks-manage.js` | Manages the user-level Codex hook workaround |
| `waza-harness-check.js` | `skill-waza-check.js` | Runs Waza on Harness skills |
| `system-one-calibrate.js` | `predictor-calibrate.js` |  |
| `system-one-colab.js` | `predictor-colab-run.js` |  |
| `system-one-collect.js` | `predictor-prompts-collect.js` |  |
| `system-one-corpus.js` | `predictor-corpus-build.js` |  |
| `system-one-curves.js` | `predictor-curves-build.js` |  |
| `system-one-cycle.js` | `predictor-cycle-run.js` |  |
| `system-one-label.js` | `predictor-prompts-label.js` |  |
| `evaluate-system-one.js` | `predictor-evaluate.js` |  |
| `system-one-skill-path.js` | `skill-path-resolve.js` | Resolves a path inside any skill |
| `system-one-observations-export.js` | `observation-export.js` |  |
| `system-one-observations-import-codex-sessions.js` | `codex-observation-import.js` |  |
| `system-one-observations-import-store.js` | `observation-store-import.js` |  |
| `system-one-observations-review.js` | `observation-review.js` |  |
| `system-one-train.py` | `predictor-train.py` |  |
| `system-one-fit-layer.py` | `predictor-layer-fit.py` |  |
| `system-one-train-ngram.py` | `predictor-ngram-train.py` |  |
| `system-one-train-laya.py` | `predictor-dense-train.py` | Named after a model |
| `system-one-calibrate-laya.py` | `predictor-dense-calibrate.py` | Named after a model |
| `system-one-compare-laya.py` | `predictor-dense-compare.py` | Named after a model |
| `system-one-export-laya.py` | `predictor-dense-export.py` | Named after a model |
| `system-one-label-laya.py` | `predictor-dense-label.py` | Named after a model |
| `system-one-perintent-laya.py` | `predictor-dense-intent-score.py` | Named after a model |

## 7. Names inside the code

| Kind | Now | New |
|---|---|---|
| Library | `lib/fable-contracts.js` | `lib/team-contracts.js` |
| Library | `lib/ledger-match.js` | `lib/experience-match.js` |
| Library | `lib/local-errors.js` | `lib/experience-store.js` |
| Library | `lib/local-error-source.js` | `lib/experience-draft-source.js` |
| Library | `lib/agy-adapter-core.js` | `lib/antigravity-adapter-core.js` |
| Self-evolve script and schema | `lesson-candidate` | `experience-candidate` |
| Provider script | `providers/check-packet-write-set.js` | `providers/card-write-set-check.js` |
| Folder | `scripts/system-one/` | `scripts/predictor/` |
| Folder | `scripts/system-one-cycle/` | `scripts/predictor-cycle/` |
| Model adapter | `laya_adapter.py`, `cua_adapter.py` | `dense_adapter.py`, `option_adapter.py` |
| Hook id | `harness:<phase>:<old hook name>` | `harness:<phase>:<new hook name>` |
| Variable | `HARNESS_SYSTEM_ONE_*` | `HARNESS_PREDICTOR_*` |
| Command flag | `--packet` | `--card`; the old flag still works |
| npm command | `system-one:install` | `predictor:install` |
| npm command | `errors:sync`, `errors:local` | `experience:index`, `experience:draft` |
| JSON field | `fableProfile`, `fableAlias` | `profile`, `profileAlias` |
| Profile value | `orchestrator`, `reasoning`, `mechanical` | `deep`, `standard`, `light` |
| Prohibition value | `fable` | `team` |
| Reason code | `user-prohibited-fable`, `fable-profile-lookup`, `active-fable-worker-candidate-only` | `user-prohibited-team`, `profile-lookup`, `active-team-worker-candidate-only` |
| Memory value | `persist-via-self-evolve` | `persist-via-experience-review` |
| Variable | `FABLE_HOST_ID`, `FABLE_WORKSPACE_ROOT`, `FABLE_AUDIT_FILE` | The matching `HARNESS_*` variable where one exists; otherwise `HARNESS_TEAM_AUDIT_FILE` |
| Command flag | `--hide-ledger` | `--hide-experiences`; the old flag still works |
| Workflow plan field | `systemOne` | `predictor` |
| Text shown to the model | `SYSTEM ONE`, `FABLE …` headings | `PREDICTOR`, `TEAM …` headings |

**Same word, different thing:** `verify-before-claim` is both a skill and a required rule in every workflow plan. Only the skill is renamed. The rule keeps its name, so a plain search and replace would be wrong here.

Folders and state files on a user's machine keep their names. The [rollout plan](naming-rollout-plan.md) explains why.

## 8. Tests

Test files use `<topic>-<component>-<purpose>.test.js`.

| Part | Values |
|---|---|
| Topic | One of the fourteen documentation topics, in a short form such as `hooks`, `docs` or `hosts` |
| Component | The new name of what the test protects |
| Purpose | `behavior`, `security`, `portability`, `packaging` or `consistency` |

Example: `mechanism-2f-stop-gate.test.js` becomes `hooks-verification-remind-behavior.test.js`. The issue number moves into a comment at the top of the file.

The topic is one of `state`, `routing`, `skills`, `hooks`, `verify`, `experience`, `predictor`, `team`, `docs`, `hosts`, `eval`, `usage` and `repo`. `ci/mechanism-test.js` runs every `*.test.js` and `*.test.mjs` directly in `ci/`, whatever the rest of its name; other endings and subfolders are not tests for it. Only the files listed in `ci/lib/tests-run-elsewhere.json` are left to the command named there. Test files that were already readable, or that another command starts, keep a shorter name.

## 9. Aliases and rollout

The design below is a plan. Only the parts marked "exists" are available today.

```mermaid
flowchart LR
  M["One rename map<br/>old name → new name"] --> R["Router<br/>finds a skill by alias"]
  M --> D["harness doctor<br/>reports old names, changes nothing"]
  M --> S["harness plugin-sync<br/>previews, then updates"]
  M --> T["Consistency test<br/>rejects names that break the rules"]
  D -->|"names the fix"| S
  S -->|"check again"| D
```

**One map, four readers.** The rename map is a data file. Nothing else repeats the list, so the router, the two commands and the test cannot disagree.

| What depends on an old name | How it stays working | `doctor` reports | `plugin-sync` does |
|---|---|---|---|
| Skill names | An `alias` field in the skill's metadata (exists) | Settings and rules that still use the old name | Nothing; the alias covers it |
| Hook paths in Claude Code | The plugin ships its own hook list, so an update replaces both together | A path to a file that no longer exists | Updates the plugin (exists) |
| Hook paths in Codex | Hooks run from a copied runtime for one version, so the old copy keeps working until it is refreshed | A runtime older than the installed plugin | Refreshes the copy (exists); Codex may ask for hook approval again |
| `HARNESS_SYSTEM_ONE_*` variables | The code reads the new name first, then the old one | Old variables still set, and where | Shows the replacement; edits a settings file only after confirmation and with a backup |
| Local observations, training data and models | The folder on disk keeps its current name | Data that cannot be found | Nothing; no data is moved |

- `harness doctor` runs the same checks from the V1 and the V2 command.
- `plugin-sync` already has `--dry-run` and handles Claude Code, Codex and Antigravity. OpenCode and copied installs still need a decision.
- An alias helps Harness find a skill. It does not make a host accept the old name as a typed command.
- Historical records keep the old names: the changelog, benchmark results and closed issues.

**Risks to handle:**

| Risk | Handling |
|---|---|
| Hooks, scripts, the installer and tests name skills such as `fable-mode` and `to-spec` directly | One commit renames a thing and everything that refers to it, so no commit leaves a broken reference |
| The document policy check runs from the base branch and lists its files by path | Rename those files in their own pull request, with owner review |
| Installed hooks are matched by id, so a changed id leaves the old hook beside the new one; old agent files also stay behind | Remove entries by their old name during the upgrade. Skills that no longer exist are already removed |
| Saved sessions and observations store values such as `fable-staged` | Write new values, keep reading the old ones |
| `package.json` exposes `bootstrap.js` as the package entry point | Keep a small file at the old path for one major version |
| `evals/<skill>/` folders must match skill names, and an alias adds to the 500-token limit | Move both in the same commit and check the token count |

The order, the size of each batch and the checks are in the [rollout plan](naming-rollout-plan.md).
