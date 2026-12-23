# Shared Naming Table

> **Status:** Proposal for owner review. Nothing has been renamed. Old names stay valid until the table is approved and the rename ships.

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
| A lesson not approved yet | `draft` | local error candidate |
| Where a lesson applies | `address` | ledger `match` |
| Result recorded by a tool | `witness` | evidence, verification claim |
| The whole picture of a task | `board` | workflow plan, packet directory |
| One piece of work on the board | `card` | packet |
| Work done by one agent | `solo` | `direct-single`, `iterative-single` |
| Staged work done by several agents | `board` topology | Fable, `fable-staged`, `fable-parallel` |
| Roles | `coordinator`, `advisor`, `tester`, `worker`, `reviewer` | Fable orchestrator, workers and verifier |
| Capability levels | `deep`, `standard`, `light` | opus, sonnet and haiku profiles |
| Local model that suggests the next step | `predictor` | System One |

**Status**, tier and workflow keep their names.

## 3. Skills

| Now | New | Reason |
|---|---|---|
| `harness-everything` | *(keep)* | Product name and entry point |
| `tdd` | *(keep)* | Widely known |
| `code-review` | *(keep)* | Widely known |
| `security-review` | *(keep)* | Widely known |
| `git-commit` | *(keep)* | Already noun-action |
| `browser-qa` | *(keep)* | Widely known |
| `fable-mode` | `board-run` | Shares its name with a model |
| `fable-discipline` | `board-context-check` | Shares its name with a model; never blocks |
| `environment-detection` | `environment-sense` | Shared V2 term |
| `error-ledger-bootstrap` | `experience-bootstrap` | Shared V2 term |
| `self-evolve` | `experience-review` | Reads like the whole project's theme; the skill is the periodic review |
| `zoom-out` | `approach-reassess` | Metaphor; does not say what it does |
| `grill-me` | `plan-challenge` | Metaphor; does not say what it does |
| `grill-with-docs` | `domain-challenge` | Metaphor; differs from the previous one by checking the domain model |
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
| `multi-agent-workspace` | `workspace-scaffold` | No action |

### Capability levels and nested references

| Now | New | Reason |
|---|---|---|
| `fable-mode/fable-opus` | `deep` | Shares its name with a model |
| `fable-mode/fable-sonnet` | `standard` | Shares its name with a model |
| `fable-mode/fable-haiku` | `light` | Shares its name with a model |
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
| `context-compact` | *(keep)* | Handles context compaction |
| `boundary-guard` | `context-read-guard` | Blocks oversized reads; "boundary" also means worktree and scope |
| `depth-guard` | `file-overwrite-remind` | Reminds before overwriting a file that was not read |
| `atomic-commit-check` | `commit-atomic-check` | Counts edits since the last commit |
| `contract-test` | `stage-contract-check` | Runtime hook, not a test |
| `ledger-lesson` | `experience-deliver` | Delivers a matching lesson before an action |
| `dispatch-reminder` | `dispatch-remind` | Points a launch at the dispatch command |
| `observation-hook` | `observation-record` | Records one observation per turn |
| `state-persist` | `session-state-save` | Saves session state |
| `stop-gate` | `verification-remind` | Reminds; it is not a hard gate |
| `workflow-gate` | `workflow-remind` | Reminds; it is not a gate |
| `workflow-stop-gate` | `workflow-stop-remind` | Reminds at Stop |
| `workflow-disposition` | `workflow-control` | Command for plan, start, step and escape |
| `workflow-mutation-denied` | *(remove)* | Does nothing since #190; confirm no host still registers it |
| `telemetry-adapter` | `telemetry-record` | Records local telemetry |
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
| `agy-stop` | `antigravity-stop-check` | One name per host |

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
| `self-heal` | `install-audit` | Audits the installation |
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
| `system-one-skill-path.js` | `predictor-path-resolve.js` |  |
| `system-one-observations-export.js` | `observation-export.js` |  |
| `system-one-observations-import-codex-sessions.js` | `observation-codex-import.js` |  |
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

## 7. Tests

Test files use `<topic>-<component>-<purpose>.test.js`.

| Part | Values |
|---|---|
| Topic | One of the fourteen documentation topics, in a short form such as `hooks`, `docs` or `hosts` |
| Component | The new name of what the test protects |
| Purpose | `behavior`, `security`, `portability`, `packaging` or `consistency` |

Example: `mechanism-2f-stop-gate.test.js` becomes `hooks-verification-remind-behavior.test.js`. The issue number moves into a comment at the top of the file.

The per-file list follows once these rules are approved, because each of the 253 files has to be read to find its purpose.

## 8. Aliases and rollout

- Each renamed skill lists its old name in an `alias` field in its metadata. **This field does not exist yet.** The router and the consistency checks must learn to read it before any skill is renamed.
- An alias helps Harness find a skill. It does not make a host accept the old name as a typed command.
- Installed hook settings contain file paths. An upgrade must rewrite them in the same step, or hooks on existing machines will stop working.
- Historical records keep the old names: the changelog, benchmark results and closed issues.
- A consistency test rejects new names that break the rules, so the rules do not depend on memory.

Order: alias support, then skills and agents, then hooks and scripts together with the installer upgrade, then tests.
