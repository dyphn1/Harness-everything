# OpenAI / ChatGPT Plugin Packaging

Harness Everything ships an Agent Plugin package under `plugins/harness-everything/`. The root skill directories remain canonical; packaged copies are synchronized from them.

## Architecture

```mermaid
flowchart TD
    U([User prompt]) --> H[UserPromptSubmit hook]
    H --> K[Harness Kernel Router]
    K --> I[Required invariants]
    I --> A[Agent chooses useful domain skills]
    A --> E[Execute / inspect / edit]
    E --> P[PreToolUse guards]
    P --> T[Supported local tool]
    T --> Q[PostToolUse state and evidence]
    Q --> V{Objective evidence?}
    V -->|yes| D[Evidence-backed completion]
    V -->|no| R[Diagnose and retry]
    R --> F{Would reassessment improve the next step?}
    F -->|no; next check is justified| E
    F -->|yes; agent chooses| Z[Agent-initiated Zoom out]
    Z --> E

    S[SessionStart hook] --> C[Cognitive OS policy]
    C --> K
    G[SubagentStart / Stop] --> A
    X[Stop hook] --> V
```

The local OpenAI adapter observes cross-cutting invariants through the lifecycle events that it packages. Required bindings are declared per active step/stage; the selected topology is mandatory with scoped, evidence-backed escape. The [workflow runtime](../routing-workflow/workflow-runtime.md) documents active binding visibility, pending/running/satisfied/blocked state, Fable entry, worktree isolation, completion evidence, and degradation limits. Tool enforcement is limited to the host tool names declared in `hooks/hooks.json`.

## Package layout

```text
plugins/harness-everything/
├── plugin.json                 # portable Agent Plugin manifest
├── .codex-plugin/plugin.json   # Codex compatibility manifest
├── hooks/
│   ├── hooks.json
│   ├── session-start.js
│   └── scripts/                # shared runtime hook dependencies
└── skills/                     # the synchronized canonical skills
```

The portable manifest follows the Agent Plugins schema and uses a root `skills/` directory. OpenAI-specific hook and interface metadata lives under `extensions.com.openai`; the compatibility manifest keeps the legacy `.codex-plugin` shape for clients that still expect it. These are two distribution manifests for the same package, not two different products.

The package is intentionally skill-only: it does not declare `mcpServers` or `apps`. Hooks are a local package capability and require the host’s trust/review flow; they are not a claim that every OpenAI surface provides the same lifecycle enforcement.

Run:

```bash
npm run plugin:sync
npm run test:plugin:openai
npm run test:plugin:submission
```

`plugin:sync` refreshes package copies from canonical skill directories and copies the shared hook runtime/dependencies into the package. Text parity is normalized to LF so the same package is reproducible from Windows and Unix checkouts. The checks compare both skill trees byte-for-byte, validate both manifest forms, execute local hook entry points, and verify deterministic routing/runtime behavior.

## Generated host distribution (#706)

```mermaid
flowchart LR
    S["Canonical skills, hooks, runtime"] --> G["plugin:sync"]
    M["Tracked host manifests and hook registrations"] --> G
    G --> P["Local package (ignored by Git)"]
    S --> T["scripts/host-plugin-stage.js"]
    M --> T
    T --> A["CI artifact + parity checks"]
    P --> N["npm tarball (release prepare runs plugin:sync)"]
    T --> D["host-plugin branch (release job)"]
    D --> C["Codex marketplace (git-subdir)"]
    T --> Y["Antigravity sync from a checkout"]
```

The repository tracks only the host-specific manifests and hook registrations of `plugins/harness-everything/` (plus three `spec-write` copies that doc-governance pins; see below). Everything else in the package is generated. After cloning, and after editing canonical sources, run `npm run plugin:sync` to materialize the package in your checkout; Git ignores the generated paths, and default ripgrep searches skip them. Use `rg --no-ignore` to inspect the generated runtime.

To produce the same hook-capable Codex/Antigravity package without reading its generated files or modifying the checkout, choose a new output directory outside the source tree whose parent already exists.

```bash
node scripts/host-plugin-stage.js /tmp/harness-host-plugin
```

The consistency job compares the staged package against the tracked package (all relative paths and LF-normalized content) and runs a SessionStart hook from the standalone output. Staging and `npm run plugin:sync` accept only regular files and directories: a symlink or special entry in a copied input or in the generated tree stops the run with a diagnostic naming its path, and no partial package is left behind. The parity check reports such entries instead of skipping them, so a link back into the source checkout cannot ship while file lists and hashes still match. The Ubuntu leg uploads `harness-host-plugin.tar.gz` with the package root and dotfiles preserved. This is a CI artifact bound to the tested commit. At release, the prepare step runs `npm run plugin:sync` so the npm tarball carries the package, and the release job publishes the package generated from the new tag to the `host-plugin` branch.

### Distribution consumers

| Consumer | Input after #706 | How it stays correct |
| --- | --- | --- |
| Claude Code | `.claude-plugin/marketplace.json` points at the repository root; canonical skills and Claude hooks | Unchanged; does not read `plugins/harness-everything/` |
| Codex local and managed marketplace | `.agents/plugins/marketplace.json` on `main` is a `git-subdir` source: this repository, `ref: host-plugin`, `path: ./plugins/harness-everything` | The release job publishes the package generated from each release tag to `host-plugin`; the branch also carries a local marketplace for `--ref host-plugin` |
| Antigravity | `scripts/plugin-sync.js` stages a fresh package from the canonical sources when run from a Git checkout, or uses the shipped package from the npm tarball | Completeness check before the atomic copy; fresh install and update parity tests |
| npm | The tarball carries the canonical runtime and the generated package; `.npmignore` replaces `.gitignore` for npm | Release prepare runs `plugin:sync`; a test checks `.npmignore` equals `.gitignore` minus the generated block and that the tarball package equals a fresh staging |
| Public OpenAI submission | `scripts/openai-submission-build.js` reads the package skills | Byte-identical bundle from a fresh staging |
| Codex compatibility hooks | `scripts/codex-hooks-manage.js` copies a complete package (Codex cache, npm package or checkout) into the chosen Codex home | From a checkout, the untracked generated files count as released only if the checkout is clean and they equal a fresh staging; incomplete packages are refused |

### Baseline and migration evidence

At `fcd39059` (after #705), the package contains 345 tracked regular files (2,526,294 bytes), of which 337 have an identical blob outside the package (2,460,826 bytes). Git already shares identical blobs, so these are working-tree and search costs; they cannot be read as Git object-store savings. Of 55 canonical hook files, 54 have an identical packaged counterpart. The hook state import is rewritten and the package contains an additional workspace library. Independent scratch generation reproduced all 345 paths with zero byte differences, and deleting the generated hook scripts made the standalone SessionStart fail to load.

The generated-path markings cover 340 of 345 package files; the default hidden-inclusive ripgrep package inventory drops from 345 to 5. (After #707 adds `scripts/lib/regular-tree.js` and `scripts/lib/host-package.js`, which the package mirrors, the counts are 342 of 347 and 347 to 5.) For the literal `Cognitive OS policy is active`, `git grep -l` at `fcd39059` (`HEAD`) finds 5 files (3 without the generated copies). In the updated checkout (excluding `.git` and `node_modules`), `rg -l --hidden --no-ignore` finds 6 files and `rg -l --hidden` finds 4 files (the extra hit in both is this document); in both states, the 2 omitted hits are the generated plugin copies (`plugins/harness-everything/hooks/session-start.js` and `plugins/harness-everything/hooks/scripts/codex-session-start.js`).

A bounded paired `codex exec` token probe (`gpt-6-luna`, `model_reasoning_effort="medium"`, `hooks = false`, `--ephemeral`, read-only sandbox) ran on `git archive HEAD hooks plugins/harness-everything` with `.ignore` absent (baseline) versus present (treatment) in counterbalanced order (`session-start`: baseline first; `compact-transcript`: treatment first). Each arm ran `rg -l '<literal>' .` with default ignore rules and read every matched file in full via `cat`. All four runs exited `0` with `cache_write_input_tokens: 0` and `reasoning_output_tokens: 0`:

| Task (literal query) | Arm (order) | Hits | Input tokens (cached) | Output tokens | Seconds |
| --- | --- | --- | --- | --- | --- |
| `session-start` (`Cognitive OS policy is active`) | baseline (1st) | 3 | 36,633 (32,597) | 288 | 12.27 |
| `session-start` (`Cognitive OS policy is active`) | treatment (2nd) | 1 | 35,257 (32,556) | 232 | 11.14 |
| `session-start` delta (treatment - baseline) | - | -2 | -1,376 (-3.76%; -1,335 uncached) | -56 | -1.13 |
| `compact-transcript` (`function transcriptVerified`) | treatment (1st) | 1 | 35,712 (32,544) | 297 | 13.12 |
| `compact-transcript` (`function transcriptVerified`) | baseline (2nd) | 2 | 36,932 (32,581) | 378 | 14.80 |
| `compact-transcript` delta (treatment - baseline) | - | -1 | -1,220 (-3.30%; -1,183 uncached) | -81 | -1.68 |

Across both pairs, total input tokens fell from 73,565 to 70,969 (-2,596; uncached 8,387 to 5,869, -2,518) and output tokens fell from 666 to 529 (-137). These results cover only that two-task read-only search-and-read probe over `hooks/` and `plugins/harness-everything/`; full end-to-end tasks and live-client installation/upgrade remain unmeasured (file-level install and upgrade parity is covered under Phase 2 below).

Codex documents Git-backed package sources (`url` and `git-subdir`) and npm sources in [plugin packaging](https://developers.openai.com/plugins/build/plugins). A dedicated release distribution can eventually host the standalone artifact, but first validate fresh install and update from the existing marketplace identity on supported clients, including the managed workspace and AGY/compatibility installers. The CI artifact is the candidate for that experiment. A release download URL alone cannot satisfy the existing local marketplace entry, and repository-relative symlinks cannot satisfy the self-contained compatibility copy. Codex's `npm` source has no subpath, so the package would need its own npm name; this repository uses `git-subdir` on a generated branch instead (see Phases 3 and 4 below).

### Install and upgrade parity (Phase 2)

`ci/host-distribution-parity.test.js` (part of `npm run test:plugin:openai`) stages the standalone package and drives each consumer's own install path from it and from the tracked package:

| Consumer | What the test runs | Result required |
| --- | --- | --- |
| Codex local and managed marketplace | A marketplace root with the same `.agents/plugins/marketplace.json` whose `./plugins/harness-everything` is the generated package | Same marketplace and plugin identity, policy, manifest fields, completeness result and package tree hash |
| Codex compatibility hooks | `codex-hooks-compat` `install` into fresh homes; an upgrade from an older release (different version, changed and extra hook script); an existing tracked install switched to the generated source | Same install result, `hooks.json`, manifest entries, runtime directories and runtime hashes; the upgrade keeps the previous runtime; the switch leaves `hooks.json` unchanged |
| Antigravity | `plugin-sync` AGY install into an empty target and update over an older release, from each source | Installed tree equals the package exactly, with no stale files from the older release |
| npm | `npm pack --dry-run --json --ignore-scripts` | The tarball's `plugins/harness-everything/` file list equals the generated package |
| Public Skills submission | `build-openai-submission` `build` from each source | Byte-identical bundle and per-file manifest |

Every installing consumer now refuses an incomplete package before writing anything (`scripts/lib/host-package.js`): the three manifests and two hook registrations must exist, agree on name and version, the Codex manifest must point at `./skills/` and `./hooks/hooks.json`, at least one skill must have `SKILL.md`, every hook script referenced by either registration must exist inside the package, and no symlink or special entry may be present. Staging, Codex compatibility hooks and AGY sync (which takes an optional `agySourcePackage`) apply it; the test removes one referenced hook script and checks that each consumer refuses it and leaves an existing install untouched.

Not covered: live `codex plugin` and `agy` CLI install and refresh, the managed ChatGPT workspace import, and Claude Code, which installs from the repository root and does not read this package. Phases 3 and 4 are below.


### Distribution branch and tracked boundary (Phases 3 and 4)

**Phase 3: consumers use the generated package.** `scripts/host-plugin-publish.js` stages the latest `v*` release tag in a temporary worktree with that tag's own `scripts/host-plugin-stage.js` and commits the result to the `host-plugin` branch: `plugins/harness-everything/` (the package), `.agents/plugins/marketplace.json` (local source) and a README. It only fast-forwards, never moves the branch to an older version, and does nothing when the tree is unchanged, so the release job runs it after every `semantic-release` run and a rerun repairs a missed release. `ci/host-plugin-dist.test.js` checks bootstrap, dry run, idempotent rerun, fast-forward and the no-downgrade rule against a fixture repository and a bare remote. The Codex marketplace on `main` now points at that branch; Antigravity and the compatibility hooks use generated packages as described in the table above.

**Phase 4: generated files are not tracked.** `.gitignore` keeps the generated package out of Git; `ci/host-distribution-tracked-boundary.test.js` (run by `npm run test:plugin:openai`) fails if any other path under `plugins/harness-everything/` is tracked, if the tracked files differ from what `plugin:sync` writes, if `.npmignore` drifts from `.gitignore`, or if a release asset could commit a generated path (`.releaserc.json` no longer lists the package `skills`, `hooks` or `rules`, and `*/**/SKILL.md` excludes the package). Every CI job that reads the package runs `npm run plugin:sync` first, and the consistency job still stages and uploads the complete package.

Three files stay tracked although they are generated: `skills/spec-write/scripts/doc-check.js`, `doc-lifecycle.js` and `project-docs-resolver.js` under the package. `scripts/docs-policy-check.js` lists them as trust surface, so removing them turns the doc-governance check into `REVIEW_REQUIRED` until an external reviewer approves; they can be dropped in a follow-up that does that review.

| Measure (`ca812ef5`, the first #707 commit, to this PR) | Before | After |
| --- | ---: | ---: |
| Tracked files under `plugins/harness-everything/` | 345 | 8 |
| Tracked bytes under `plugins/harness-everything/` | 2,526,294 | 232,800 |
| Tracked files in the repository | 2,499 | 2,169 |
| npm tarball file list (`npm pack --dry-run`, generated package present) | 2,450 files | 2,450 files, identical paths |

These are working-tree and diff counts: Git already shared the identical blobs, so the object store shrinks little. The search and token-probe figures above measure `.ignore` filtering, not this removal.

**Checks that need live clients.** These were not run in CI and need a person on a machine with the clients, after the first release that includes this change has published the `host-plugin` branch:

1. `codex plugin marketplace upgrade harness-everything`, then install or refresh `harness-everything`, and confirm `~/.codex/plugins/cache/harness-everything/harness-everything/<version>/` holds the release version and that a session start prints the Cognitive OS context.
2. On a machine with the plugin installed from the old local source, run the same upgrade and confirm the plugin keeps its identity and settings.
3. `node scripts/plugin-sync.js --host agy` from a checkout and from the npm package, and confirm Antigravity loads the hooks.
4. `npm run codex:hooks -- install` (the checkout form of `harness codex-hooks install`) from a clean checkout after `npm run plugin:sync`, then `npm run codex:hooks -- status`.
5. Re-import the managed ChatGPT workspace plugin if one is in use.

## Managed ChatGPT workspace import

OpenAI documents GitHub marketplace import for workspace administrators. The repository provides both `.agents/plugins/marketplace.json` and `.claude-plugin/marketplace.json`; the source entry resolves to `plugins/harness-everything/`.

Use the repository URL as the source, leave Path empty so the marketplace is read from the repository root, and select the intended branch (normally `main`). In the OpenAI Admin Console, select the workspace and use **Plugins > Add > Import marketplace**. Save the import report with the source/ref and client version, set the installation policy, then install and invoke a representative skill from a fresh eligible member session. Use **Marketplaces > Sync now** after a branch update and retain the sync report and the updated skill result. OpenAI also documents automatic daily sync.

This repository contains the marketplace/package artifacts and deterministic import-shape checks. It does not contain a managed-workspace import report or a fresh host smoke-test artifact, so those operations remain `Unknown` in the compatibility matrix.

Official documentation: [Importing and syncing plugin marketplaces from GitHub](https://help.openai.com/en/articles/20001504-importing-and-syncing-plugin-marketplaces-from-github) and [Plugins in Codex](https://help.openai.com/en/articles/20001256-plugins-in-codex).

## Local Codex / OpenAI package

The local package path is distinct from the general `--codex` installer. The general installer writes advisory `AGENTS.md` and repo-scoped `.agents/skills/`; the plugin package additionally contains local session, prompt, supported-tool, subagent, and stop hooks.

The package tests prove the following repository-side contract:

- the portable root manifest and `.codex-plugin` compatibility manifest agree on identity, version, interface, and hook entry point;
- the root `skills/` tree contains the canonical skills;
- Windows and POSIX hook commands resolve through `PLUGIN_ROOT`;
- session start emits the compact policy and prompt submission invokes invariant-first routing;
- supported local `Bash` and `apply_patch` calls receive the packaged guards and state tracking;
- subagent lifecycle and stop verification contracts are covered;
- identical routing input produces identical output.

These are package/mechanism results. They do not prove that a live Codex or ChatGPT host loaded the package; a preserved host/session artifact is required for that claim. OpenAI’s current event/tool contract is documented in the [Codex/ChatGPT hooks reference](https://learn.chatgpt.com/docs/hooks).

## Public Skills-only submission

OpenAI’s public submission flow supports a **Skills only** plugin. This is separate from managed-workspace marketplace import and from the local hook-capable package.

Build the final upload from the synchronized package:

```bash
npm run plugin:submission:build
```

The generated ZIP has a portable root `plugin.json` and the synchronized `skills/<name>/...` tree. It does **not** include the local `.codex-plugin` lifecycle hooks, MCP definitions, or app wrappers. The generated checksum manifest records each file and the ZIP SHA-256. OpenAI documents a supported plugin manifest as an upload requirement. [Submission error reference](https://developers.openai.com/plugins/deploy/submission-errors#plugin-manifest-errors)

The [public submission runbook](../../submission/openai/README.md) covers the developer identity, ZIP upload, automated scans, and publication. It also links to the project smoke cases for a fresh session. Use the [OpenAI submission guide](https://developers.openai.com/plugins/deploy/submission) to confirm the portal requirements.

## Evidence boundary

The local plugin and public Skills-only artifact must not be conflated:

| Artifact | Repository evidence | Claim that is safe today |
| --- | --- | --- |
| Portable/root plugin package | Manifest, tree, hook, and routing mechanism tests | Package shape and local mechanism are verified |
| Managed workspace marketplace | Marketplace JSON and source-path checks | Import-ready repository artifact; live import remains unverified |
| Public Skills-only ZIP | Deterministic builder, portable manifest, and smoke-case inputs | Reproducible skills bundle; approval and live public behavior remain unverified |

See the [platform capability matrix](platform-capabilities.md) for the complete ten-dimension status table and official source URLs.

## Publication smoke checklist

Before public submission, run `plugin:sync`, both OpenAI package checks, and the platform compatibility check. Check that the packaged skills match canonical sources after EOL normalization and that the ZIP is reproducible. Confirm the publisher identity and portal permissions, and run the project smoke cases against the exact bundle being submitted.
