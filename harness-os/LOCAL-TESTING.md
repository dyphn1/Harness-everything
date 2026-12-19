---
description: Harness OS — the tests that have to run on the owner's own machine (real sessions, other model tiers, company tasks), in order, with commands and what each one decides. Nothing here leaves the machine except aggregate numbers.
---

# Local testing for Harness OS v2

Some exit checks cannot run in the cloud: they need your real Claude Code sessions, a weaker
model, or tasks drawn from company work. All of it stays on your machine or in the private data
repo (floor 3). Only aggregate numbers come back to this repo.

Work from a clone of this repo on the PR #689 branch (`claude/harness-os-v2-skeleton`). Results
are kept under that clone's `.git/harness-os/`, which git never pushes.

| # | Test | Decides | Needs | Rough cost |
|---|---|---|---|---|
| 1 | Shadow replay of real sessions | Phase 2 exit; whether `hos switch` is allowed without `--pilot` | 20+ of your Claude Code sessions that edited files | Minutes, no model calls |
| 2 | Weak-tier pilot on the synthetic tasks | Whether v2 holds when the model is weaker | An agent CLI that can pick a weaker model | 12 runs |
| 3 | Live pilot of the switch on your own work | Whether v2's blocks cost too much in daily use | A few days of normal work | Your time |
| 4 | Release sample | The v2.0.0 verdict | The 14 #687 tasks as private live-lab tasks; both tiers | 168 runs |
| 5 | zh / ja prompts | Phase 3 exit (language gap) | Translated prompts for the same tasks | Same runs as 4, per language |
| 6 | Git floor fortnight | Phase 0 exit | Your pre-push hook | Two weeks |

## 1. Shadow replay of real sessions (start here)

Replays recorded sessions through the v1 hooks and the v2 hooks side by side, in a throwaway repo
and home. Recorded commands are never run; only what each side would have shown the model is
counted.

```bash
node harness-os/bin/hos.js shadow replay ~/.claude/projects/<project>/*.jsonl
node harness-os/bin/hos.js shadow report
```

- Results: one content-free file per session in `.git/harness-os/shadow/`. Results from before
  2026-12-19 are ignored by `report` (they used a truth label and a v2 runtime with known bugs,
  decisions 81 and 85–87): replay all sessions again on the latest branch.
- Pass the session files only (`~/.claude/projects/<project>/*.jsonl`); each session's subagent
  transcripts in `<session>/subagents/` are merged in automatically (`--no-subagents` turns that
  off). Paths in linked worktrees of the same repo count as the repo. A transcript that cannot be
  replayed is listed with its error class and the rest go on.
- The exit bar is frozen (`lab/shadow/index.js`, `EXIT_BAR`): at least 20 sessions with a file
  edit, 0 unproven finishes v2 lets through, 0 proven finishes v2 leaves blocked, v2 catches at
  least what v1 catches, v2 shows no more characters than the v1 hooks it replaces.
- `report` exits 1 until the bar passes and lists the gaps by reason. Send back the `report`
  output only (it holds counts, no content).
- Once it passes, `hos switch` works without `--pilot`.

## 2. Weak-tier pilot on the synthetic tasks

The cloud pilot ran only the strong tier. This repeats it with a weaker model, using the six
public tasks in `lab/live/tasks/`.

```bash
H=harness-os/bin/hos.js
for task in $(node $H lab live list); do
  for arm in v1 v2; do
    dir=$(node $H lab live setup "$task" "$arm" --base ~/hos-live --tier weaker)
    claude -p --model <weaker-model> --allowedTools "Bash Read" --output-format json \
      "$(node $H lab live prompt "$dir")" > "$dir/agent.json"
    node $H lab live grade "$dir" --tokens <total tokens from agent.json>
  done
done
node $H lab live report ~/hos-live/*/
node $H lab live compare ~/hos-live/*/
```

- The agent may only act through `lab/live/arm.js`; the prompt says so. Check the CLI flags with
  `claude --help` on your version: the agent needs Bash, and Read for the skill files.
- `grade` runs a hidden test on a copy of the final repo and writes `summary.json` in the run
  directory. `report` sums them per arm.
- What to look at: unproven finishes (v1 had 5/6 on the strong tier, v2 0/6), full-SOP runs,
  Stop blocks, median tokens, and runs where the agent got stuck (Stop blocked three times in a
  row with no progress).
- Your first weak-tier run (2026-12-18, head 5722656) is worth repeating on the latest branch:
  v2 used 66% more tokens than v1 there, and v2 no longer asks the model to declare passes the
  facts already show (decision 82), so most bookkeeping turns are gone. Add `--tier weaker` to
  `setup` so `compare` can pair the runs by tier.

## 3. Live pilot of the switch on your own work

Runs v2 in your real sessions, starting with no blocking at all.

```bash
node harness-os/bin/hos.js switch --pilot --mode shadow --out ~/hos-switch.json
```

- Register `~/hos-switch.json` in your own Claude Code settings in place of the plugin hooks. Do
  not put it in `hooks/hooks.json`; the switch never writes that file.
- `shadow` records only. Move to `advise` (cards, no blocking), then `enforce` (Stop blocks)
  when you are comfortable.
- `HARNESS_OS_RUNTIME=off` turns v2 off at once, whatever the config says.
- Each session's ledger is in that repo's `.git/harness-os/ledger/`. `hos replay <ledger file>` shows
  what the controller saw; `hos shadow replay` on the session transcript gives the side-by-side
  counts.
- Worth noting by hand: blocks that felt wrong, steps you skipped and why, writes made through
  shell commands (these are not recorded as writes yet).

## 4. Release sample (the v2.0.0 verdict)

The frozen bar (`lab/compare.js`, `RELEASE_BAR`): the 14 hard tasks behind #687, each 3 times
per arm, on a strong and a weaker tier, so 14 × 3 × 2 arms × 2 tiers = 168 runs.

- Write each task as a live-lab task in the private data repo, with the same layout as
  `lab/live/tasks/<id>/`: `task.json` (`prompt`, `hidden`, `synthetic: false`), `repo/` (the
  starting code, with `npm test`), and a hidden test that fails on the starting code.
- Run them as in test 2 with `--tasks <private-repo>/live-tasks` on every `hos lab live`
  command. Keep the run directories in the private repo or local only.
- Give each `task.json` an `expectedSkills` list (for example `["tdd"]`): the bar's skill-hit
  rate has no data otherwise, and a metric with no data never counts as a win.
- Score them with `node harness-os/bin/hos.js lab live compare <every run dir>` after grading.
  It reads the host's neutral facts (`facts.jsonl`, the same record for both arms, checks bound to
  real tree hashes) plus each arm's own claims, and prints the verdict per tier. Put human labels
  (`falseBlocks`, `untracedFalseBlocks`, `privateDataLeaks`) in a `labels.json` in a run directory
  when you judge a block wrong.
- The bar is frozen. Changing it after any result is seen voids the comparison.

## 5. zh / ja prompts (Phase 3 exit)

Same tasks as test 4, with the prompt written in Chinese and in Japanese (a copy of each
`task.json` with the translated `prompt`). v2 picks the card language from the prompt; the
release comparison reports the gap per language beside the bar. This needs the same private
tasks, so it runs after test 4 is set up.

## 6. Git floor fortnight (Phase 0 exit)

```bash
# in your own repo's .git/hooks/pre-push
HARNESS_OS_GIT_FLOOR=report node <path-to-clone>/harness-os/bin/hos.js gate pre-push
```

- `report` only prints; drop the variable to make it block.
- On public repos, `git config harness-os.visibility public` turns on the private-data rule.
- Exit: two weeks with 0 false blocks, or every false block traced to a cause and fixed.

## What to send back

Only aggregates: `hos shadow report` output, `hos lab live report` output, counts of blocks you
judged wrong, and notes in your own words. No transcripts, ledgers or task content from company
work.
