# System One monthly training cycle

The owner starts one cycle when ready. The public repository supplies the scripts; prompts, labels, checkpoints, and version packages stay in a private data directory. This runbook has no manual label or spot-check step.

```mermaid
flowchart LR
  A[collect local observations] --> B[label current text with Luna]
  B --> C[judge self vs Luna disagreements]
  C --> D[build CUA-S1 dataset]
  D --> E[train validity, intent, tier]
  E --> F[score fixed holdouts and compare curves]
  F --> G[package private version directory]
  G --> H[publish to private models/cua-s1 directory]
```

## Before the monthly run

- Use a fresh, private directory for this cycle, outside the Harness checkout. On POSIX hosts the scripts set directory permissions to `0700` and data files to `0600`; on Windows, use a user-private directory with a restrictive ACL.
- For cross-month comparisons, choose one absolute private history file outside the checkout and every cycle directory, then pass the same `--history` path to each month's `evaluate` or `all` command. If omitted, history remains at `<private-cycle-dir>/training/history.jsonl` for compatibility and is cycle-local.
- Set `--since` to the last completed collection boundary. `collect` requires this date and accepts an optional `--sessions` path for a non-default Codex session directory.
- Use a version ID of 1–80 characters starting with a lowercase ASCII letter or digit. Subsequent characters may include lowercase ASCII letters, digits, dots, underscores, and hyphens. Version IDs are used as written. Reuse the same data directory and version id to resume; use a new directory for the next month.
- An existing active pointer with an invalid version ID requires manual recovery. Preserve that installation and its pointer, then install and activate a checkpoint published with a valid ID in a clean directory using `--dir`. Set `HARNESS_SYSTEM_ONE_HOME` to that directory for runtime use.
- Replace the placeholders in the commands below with real paths, dates, and a version id.

## Steps

| Step | Command | Inputs → outputs | Typical duration and resources¹ | Resume |
|---|---|---|---|---|
| Collect | `node scripts/predictor-cycle-run.js collect --data-dir "<private-cycle-dir>" --since <YYYY-MM-DD>` | Local Codex session observations and the local observation store → `training/observed/prompts-observed.jsonl`, `labels-observed.jsonl`, and a count-only export report. Previous-message text and self `contextDependent` fields are removed. | Minutes for a local session scan; low CPU and local disk. | The completed step is recorded in `cycle-state.json`. Start another month in a new directory. |
| Label | `node scripts/predictor-cycle-run.js label --data-dir "<private-cycle-dir>"` | Current text only → Luna tier and intent rows in `training/relabel-luna/`. `null` maps to invalid; every other tier label maps to actionable for the validity stage. | Model latency dominates. Defaults: batches of 20, concurrency 4. | Rows already written are skipped by id. Failed batches are recorded with ids and reason codes, then retried on the next invocation. |
| Judge | `node scripts/predictor-cycle-run.js judge --data-dir "<private-cycle-dir>"` | Self tier and text-only Luna tier disagreements → private `training/adjudication/input.jsonl` and `consensus.jsonl`. Two independent votes are collected from Luna and OpenCode using current text and candidate labels. | Two model calls per batch of up to 20 disagreements; low local memory. | Completed majority and no-majority rows are skipped. Failed batches have no consensus row and are retried. A split vote is dropped during build; it does not request human review. |
| Build | `node scripts/predictor-cycle-run.js build --data-dir "<private-cycle-dir>"` | Observed text, Luna labels, consensus, behavior contradictions, and the existing frozen holdouts → consensus-adjusted tier/intent rows under `training/v1/`, raw Luna validity labels under `training/v1-validity/`, and a count-only report. | Usually seconds to minutes; memory grows with the dataset. | Safe to rerun; outputs are rebuilt from the current input files. Validation copies win over normalized train duplicates. |
| Train | `node scripts/predictor-cycle-run.js train --data-dir "<private-cycle-dir>" --version <version-id>` | The validity task reads raw Luna labels from `training/v1-validity/`; tier and intent read the consensus-adjusted dataset in `training/v1/`. Outputs CUA-S1 checkpoints, catalog-keyed validation scores, a trainer report with the catalog IDs, calibration, and `resource-guard.json` under `training/runs/<version-id>/`. | CPU training with 4 threads by default and a 6144 MB RSS ceiling. Duration depends on row count and epochs. | Completed stages are reused. If interrupted inside a stage, that stage starts again; earlier completed stages are kept. |
| Evaluate | `node scripts/predictor-cycle-run.js evaluate --data-dir "<private-cycle-dir>" --version <version-id> [--history "<absolute-private-history.jsonl>"]` | Candidate checkpoints, validation scores, and the existing frozen holdouts → score files, `curves.json`, and `trend.json` in a candidate version directory. The scorer follows the trainer catalog; curves uses the shared manifest validator and requires each score row's keys to match the stage options. It appends one immutable version row to the selected history file. | CPU scoring at one thread plus the curve calculation; typically seconds to minutes after checkpoint loading. | Cached curves and trend are reused. If the selected history lacks that version row, resume validates and appends the saved curves once without rescoring. Conflicting reuse fails. |
| Package | `node scripts/predictor-cycle-run.js package --data-dir "<private-cycle-dir>" --version <version-id>` | Trained candidate and evaluation artifacts → `training/versions/<version-id>/manifest.json` with three stage entries, relative artifact paths, thresholds, and weight SHA-256 values. The trainer catalog is the source of truth: intent includes `unclassified`, and catalog IDs, score keys, manifest options, and threshold keys agree. A `null` calibration threshold becomes `1` and the stage lists that option under `referenceOnly`, so its score stays available while it is excluded from automatic decisions. | A local file copy and hashes; usually seconds. | Safe to rerun. Repackaging an older candidate that omitted only intent `unclassified` metadata restores it as reference-only without retraining. Evaluation references carry forward. |
| Publish | `node scripts/predictor-cycle-run.js publish --data-dir "<private-cycle-dir>" --version <version-id>` | `training/versions/<version-id>/` → `models/cua-s1/<version-id>/` in the same private data directory. It prints the published path; it does not use Git. The installer reads this model directory. | A local file copy; usually seconds. | Published version ids are immutable. Use a new id for changed weights; an existing destination is not overwritten. |

¹ Durations are planning estimates, not measurements from this checkout. Model latency and dataset size vary.

## Train on Colab

The owner can start the same ordered training stages on a Colab VM from the local private cycle directory:

```sh
node scripts/predictor-colab-run.js --data-dir "<private-cycle-dir>" --version <version-id> [--gpu T4|L4|A100]
```

CPU is the default. `--gpu` selects the Colab GPU and passes `--device cuda`; CUDA runs need not be bit-identical to CPU runs. The launcher creates the remote bundle directories, then uploads only the built `training/v1/` and `training/v1-validity/` trainer inputs, the public trainer, and the two public holdout catalogs. It sends a SHA-256 manifest and checks every uploaded file on the VM before each stage. After training, the VM writes a status record with hashes for that stage's outputs; the launcher downloads the record first and verifies each downloaded file against it. Raw observations, relabels, adjudication, history, and private holdouts stay local. Each finished stage is downloaded and calibrated locally before the next task starts. Completed stages are reused on the next invocation, including after a later task fails. The launcher always attempts to stop the VM; if stopping fails, its diagnostic, the session ID, and a manual stop command are included in the CLI error. Set `COLAB_BIN` or pass `--colab` to use a different CLI binary, and optionally pass `--session` to choose its session name.

F6 extends per-stage manifest metadata with `referenceOnly`; reference-only
scores are surfaced through the router's reference diagnostics. The routing
guide records the separate H1b output enrichment and the
`workflowPlan.systemOne` contract shape.

## Run or resume the ordered path

Run the full cycle with one command:

```sh
node scripts/predictor-cycle-run.js all --until publish --data-dir "<private-cycle-dir>" --since <YYYY-MM-DD> --version <version-id> --history "<absolute-private-history.jsonl>"
```

`all` runs each step in order and stops at `--until`; it passes `--history` through to evaluation. Completed collection, label, and judge steps with their outputs are skipped. If a label or judge batch fails, `all` stops at that step without marking it complete; rerun the same command to resume. `build` can be rerun. Training resumes between completed stages; evaluation reuses complete curve artifacts; packaging can be repeated. Publish only after packaging, then use the private data directory as the install source described in the [System One routing guide](system-one-routing.md).

## Cross-cycle history and floor baseline

- History is append-only. Reusing a version id is allowed only when its saved curve content matches; duplicate or conflicting version rows fail without overwriting existing history.
- Cached resume is accepted only when the selected history reproduces its saved baseline, ordered predecessor comparisons, and verdict; incompatible history is rejected without changing history or saved artifacts.
- Each stage keeps the first compatible historical holdout row as its floor baseline. Later rows record the baseline version and compare against that same row, including after partial recovery.
- A supplied history path must resolve outside the repository and name a file. Malformed history fails visibly. On POSIX, newly created history directories and files use `0700` and `0600`; existing shared parent permissions are left alone. Windows ACLs remain the operator's responsibility.
- History has no bound active-version identity, so the active trend is reported as unknown and rollback advisories are withheld. Candidate-to-candidate curve comparisons and their existing verdicts remain available; active-version rollback semantics need an approved identity schema.

Concurrent cycles sharing one `--history` file are allowed under a **multi-writer serialized append** contract. History writes are serialized across processes by an exclusive-create lock file (`<history>.lock`) next to the history file: each writer re-reads history, validates duplicate versions and consistency, appends with a valid JSONL separator, fsyncs, and releases the lock in `finally`. Different versions both land cleanly; a losing writer for the same version exits nonzero without writing. If a prior writer dies leaving a stale lock whose owner PID is no longer alive, the next writer recovers it automatically; waiting on a live holder is bounded and fails with a clear timeout error.

For a synthetic integration check that does not read local session data or invoke model engines, prepare the earlier stage artifacts and completion entries under `.s1-work/`, then run:

```sh
node scripts/predictor-cycle-run.js all --until build --data-dir ".s1-work/<synthetic-cycle-dir>"
```

Repository-local build input is accepted only under `.s1-work/` and only when each fixture text is marked synthetic.

## Label and privacy policy

- Luna sees only each current text. Agent-dispatch requests remain valid when their text states the requested work. A `null` tier is reserved for text that requires prior conversation context to understand.
- The self `contextDependent` flag does not affect labels. Self tier disagreements and primary-intent disagreements with Luna enter the two-judge vote.
- If a majority exists, build uses that tier; with no majority or no vote, it drops the disagreement. A `tier1-with-writes` behavior contradiction raises the final tier to `tier2`.
- Validity uses Luna's original text-only tier result: null means invalid and any tier means actionable, even if the adjudicated tier differs. Tier uses consensus; intent uses Luna on agreement or an intent-vote majority, and an unresolved intent is omitted from intent training only.
- Reports and failure records contain counts, ids, field names, or reason codes only. Current and previous prompt text stays in the private cycle files and is not printed by the cycle commands.
- The cycle trains only CUA-S1 validity, intent, and tier stages. It does not train ngram or Laya models, create a new owner-reviewed holdout, publish weights to Git, or activate a version. `publish` copies the package inside the private data directory; installation and active-pointer changes are handled by the opt-in runtime workflow.
