# Multi-Agent Roles

How work is split when one session dispatches other agents. These are the standing rules for this repository; [AGENTS.md](../../AGENTS.md#multi-agent-work) carries the summary, and the repo experiences in `.harness/experiences/` deliver the checkable ones at the moment they apply.

```mermaid
flowchart LR
  O["Owner<br/>discussion + final review"] --> C["Coordinator<br/>packets, git/gh, final verification"]
  A["Advisor<br/>only long-lived agent<br/>design continuity + scope gate"] <--> C
  C -->|"RED packet"| T["Tester (one-shot)<br/>writes RED from the scope anchor"]
  T -->|"frozen RED + report"| C
  C -->|"GREEN packet"| W["Worker (one-shot)<br/>own worktree + TMPDIR"]
  W -->|"report + STATUS, exits"| C
  C -->|"review packet"| R["Reviewer (one-shot)<br/>read-only"]
  R -->|"findings: violates + witness"| C
  M["Monitor cron<br/>every 30 min"] -.->|"stale / no STATUS"| C
```

## Roles

| Role | Lifetime | Owns | Never |
|---|---|---|---|
| Owner | — | Requirements, scope bounds, PR readiness, merges, releases, gate acceptance | — |
| Coordinator | Session | Packets, dispatch, all git/gh writes, monitoring, **full test suites**, final verification | Implements large changes itself when a packet would do; accepts a report on narration alone |
| Advisor | Long-lived (the only one) | Design continuity, scope gate on fix packets, adjudication of review findings | Implements; decides owner-reserved items |
| Tester | One-shot | RED tests and oracles for one packet, frozen before GREEN | Writes product code; sees the coordinator's holdout |
| Worker | One-shot | Product changes inside its write-set | git/gh writes; full suites; edits outside the write-set |
| Reviewer | One-shot | Findings on the scope anchor's clauses | Edits tracked files; widens the attack surface beyond the anchor |
| Monitor | Session cron | Liveness report on dispatched agents and open-PR CI | Fixes anything itself |

## Coordinator

- One packet file per task; the prompt to the agent only points at it.
- Every packet states: **scope anchor** (owner lines pasted verbatim), scope and **write-set**, **gate** ("start only after X shows `STATUS: DONE`"), **verification commands**, report path, and a final `STATUS: DONE` / `STATUS: BLOCKED: <reason>` line.
- **Split by decision, not by file.** One implementation packet = one decision or one acceptance-matrix row; the shared decision ships first, each consumer wiring depends on it. A one-shot past ~30M tokens or 45 min was cut too wide: re-split.
- **Incremental re-review.** Round 1 cold review assigns 1 independent reviewer to inspect the full diff against the scope anchor. Round 2+ re-review feeds only prior findings, the fix diff, affected callers/siblings, and verification output instead of re-reading the entire codebase.
- **Fix loops by class.** If the same class of finding does not converge after 2 rounds, escalate to the Advisor or re-plan by root cause: the next packet classifies findings by root cause and names the fix *shape*, and its title must not presuppose the fix.
- **Final verification is the coordinator's.** Re-run the named tests and the full gates (`npm run verify:all`), grep the files for the claimed symbols, and re-check that each RED failed for the stated reason. Wait for every OS leg of hosted CI before calling a PR ready.
- In an owner-authorized multi-agent session, a verified fix is committed and pushed without asking again; readiness and merge stay with the owner. Solo sessions follow the host's normal commit authorization.

## Advisor

- Asked through a file: `advisor-question-N.md` (verbatim anchors, witness, coordinator proposal, numbered questions) → `advisor-answer-N.md` ending with `STATUS: DONE`.
- Gates each fix packet (`in-scope` / `CHANGES` / `out-of-scope`) and gives every review finding a `scope_disposition` with reasons. The answer's gate is pasted verbatim into the next packet.
- Keeps a notes file (decisions, scope anchor, open questions) so it can be re-anchored after a context reset.

## Tester

- Writes RED from the scope anchor and the issue text only, never from the planned implementation.
- **Strict by default:** any RED fails the suite; a RED stage uses an explicit expect-red mode.
- **The oracle must reach the code under test:** add a path-specific sentinel plus an OFF/legacy negative control, or a targeted mutant. An exit-code assertion alone is not an oracle.
- Checks each expected value against the *unchanged* code first; a "module missing" crash is a harness defect, never a reason to weaken the assertion.
- Drives the real producer (CLI/hook) at least once instead of hand-writing the state it should produce.
- One RED owner per round. RED files are frozen (sha256) before GREEN starts; for trust-critical stages the RED author and the GREEN author differ.
- For routing/keyword acceptance, the coordinator keeps a **holdout** (same classes, different wording) the tester and worker never see; acceptance is on the holdout.

## Worker

- Edits only its write-set or its own worktree; never runs git/gh write commands.
- **Runs only targeted tests** for its write-set plus cheap lint gates (`npm run test:portability`). `npm test`, `verify:all` (any mode), `test:mutations` and other whole-repo suites are coordinator-only.
- **Bounded tool output:** inspect `git diff --stat` before reading targeted files, limit search matches (filenames and counts first), and print only exit codes plus failing excerpts for tests (full logs go to an authorized artifact path when needed).
- Reads `.agents/harness-everything/errors/README.md` and every `E-*.md` record before starting (batches of 5 files), and names the records it applied. Testers do the same.
- Writes the report through `npm run report -- write …` and ends with one `STATUS:` line.

## Reviewer

- Takes its attack surface from the scope anchor only.
- **Incremental re-review:** Round 1 cold review inspects the full diff against the scope anchor; Round 2+ re-review inspects only prior findings, the fix diff, affected callers/siblings, and verification output instead of re-reading the entire codebase.
- Every finding names `violates: <clause>` with a witness (start state, input, expected, actual, positive control) and is labelled `executed`, `source-traced` or `inconclusive`. A finding with no matching clause is `unresolved`, never dropped.
- Read-only means no edits to tracked files: it runs in a throwaway clone and its report is its only output.
- **Bounded tool output:** inspect `git diff --stat` before reading targeted files, limit search matches (filenames and counts first), and print only exit codes plus failing excerpts for tests (full logs go to an authorized artifact path when needed).
- **Report channel (all one-shot roles):** write only the packet's report path; when the dispatcher captures the final message (`codex exec -o`), return the report there instead of writing the file (E-0044).

## Dispatch & Monitoring

- One fresh process per packet, in the background, with its own worktree and a `TMPDIR` outside any repo. Model and effort on the command line; output captured next to the report.
- **Stdin closed** on every headless run: append `< /dev/null` to `codex exec`, `claude -p`, `opencode run` (a missing redirect hung one review for ~6 h).
- No bypass or dangerous permission flags. Runner sandboxes differ: `codex exec -s workspace-write` cannot write `.agents/**`, has no network and cannot bind loopback; `opencode run` and `agy` have no proven sandbox, so they work only in throwaway clones and the coordinator checks `git status` afterwards.
- **Completion = process exit + a `STATUS:` line.** An exit without one is a failed run: re-dispatch fresh, never resume.
- **Fixed commands for the repeated steps.** `harness worktree <branch>` creates a worktree and runs the package script `worktree:setup`, or without it the locked install of the package manager; `harness push` runs the package script `push:gate`, pushes and compares the remote commit. It always stops at changes without a commit. With a gate it also stops at new files that git does not know, because the gate could pass with their help; ignored files count as your choice. Without that script it pushes unchecked and says so; `harness pr-wait <n>` waits for the checks. A project defines the two scripts in its `package.json`.
- **Monitor cron at every session start** (also after `/clear` or restart), off-minute, every 30 min, whether or not agents are running (delivered as a repo experience on Claude Code only; other hosts have no session cron): process elapsed time, log mtime and tail, report `STATUS:`, advisor liveness, open-PR CI (`harness pr-wait <n>` waits on the current head and starts jobs again that got no runner). List processes with `harness ps <text>`, never with `pgrep -fl`: command lines can hold API keys. A log stale >15 min, a stdin-wait line, or an exit without `STATUS:` ⇒ kill and re-dispatch fresh.

## Per-Host Files

Roles and path rules have one source each; `npm run host-rules:sync` renders them for every host, and `test:consistency` fails on drift.

```mermaid
flowchart LR
  R["docs/roles/*.md"] --> G["scripts/host-rules-sync.js"]
  P["docs/path-rules/*.md"] --> G
  G --> C[".claude/agents/ + .claude/rules/"]
  G --> X[".codex/agents/*.toml"]
  G --> A[".agents/agents/ + .agents/rules/"]
  G --> O[".opencode/agents/"]
  S["AGENTS.md (shared core)"] -.->|"read natively by all four"| C & X & A & O
```

| Host | Shared core | Roles | Path rules | Loads from a fresh clone? |
|---|---|---|---|---|
| Claude Code | `AGENTS.md` (only while the repo has no `CLAUDE.md`) | `.claude/agents/*.md` | `.claude/rules/*.md` (`paths:`) | Yes |
| Codex | `AGENTS.md` | `.codex/agents/*.toml` | — (none in Codex) | Only after the machine trusts the repo; throwaway worker clones are untrusted |
| Antigravity | `AGENTS.md` | `.agents/agents/*.md` (documented tool names only) | `.agents/rules/*.md` (`trigger: model_decision`, paths in the description) | Rules and agents yes; hooks need workspace trust |
| OpenCode | `AGENTS.md` | `.opencode/agents/*.md` (`mode: subagent`) | — (instructions are always-on only) | Yes |

Host-only facts and known issues live in [docs/hosts/](../hosts/README.md), one file per host.

Out of scope for now (owner 2026-12-19): repo hooks (v2 hooks are user-level; committing them would fire twice, and Codex needs per-machine `/hooks` approval), repo skill directories (this repo ships skills; `.agents/skills` would also leak into A/B arms), and committed permission or sandbox settings. Do not add a root `CLAUDE.md`: Claude Code stops reading `AGENTS.md` once one exists.
