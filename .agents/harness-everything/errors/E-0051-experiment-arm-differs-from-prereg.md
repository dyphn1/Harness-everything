---
id: E-0051
signature: experiment-arm-differs-from-prereg
class: process
title: "A paired-run script made an arm silently differ from its pre-registration: one arm never started, another received extra information"
sites:
  - "coordinator experiment runner scripts (run.sh / xargs batches)"
  - ".worktrees/packets/v2-replay/run.sh (local)"
violates: "Behavioral evidence rule (AGENTS.md): behavior improvement needs paired evidence, baseline vs treatment, where arms differ only in the treatment."
scope: in
status: lesson
mechanism_ref: null
episodes:
  - episode: v2-replay-r1-control-never-started
    feature: "v2 replay of past fixes, round 1"
    date: 2026-12-19
    closed: true
    rounds:
      - round: 0
        change: null
        review: "coordinator row count per arm"
        result: "macOS bash 3.2 with `set -u` aborts on an empty \"${extra[@]}\", so every control arm exited before claude started; results.jsonl held 12 treatment rows and 0 control rows. Same class as the #552 launcher defect."
      - round: 1
        change: "`${extra[@]+\"${extra[@]}\"}`; controls rerun; defect logged in infra/NOTES.md"
        review: "12 control rows present"
        result: "Closed."
  - episode: v2-replay-write-set-only-in-treatment
    feature: "v2 replay of past fixes, rounds 1–2"
    date: 2026-12-19
    closed: true
    rounds:
      - round: 0
        change: null
        review: "neon read-only review of the round-2 pre-registration (executed + source-traced)"
        result: "Only the treatment arm received the ground-truth file list (board card write_set), so round 1's gain mixed the file list, the oracle copy and the board; round 2 attempt 1 carried the same confound."
      - round: 1
        change: "round 2 aborted and rerun with information parity (prompt-accept arm gets the same file list + accept); run.sh validates arms and aborts on any setup failure; RESULTS-r1 corrected"
        review: "36/36 rows, 0 setup failures"
        result: "Closed: the gain is the information, not the board (RESULTS-r2)."
---

## Cue

You are about to launch a paired A/B batch from a shell script, or to read its first results.

## Lesson

- Before reading any result, count rows per arm against the plan; a missing arm is an infrastructure failure, not data.
- List what each arm receives (prompt lines, files, settings, hidden lists such as write sets) side by side; arms may differ only in the treatment named in the pre-registration.
- Have an independent reviewer read the pre-registration and the runner script before the batch; it found the information confound that the coordinator missed.
- In bash 3.2 scripts with `set -u`, expand optional arrays as `${a[@]+"${a[@]}"}` and abort (not echo) on setup failures.

## Evidence

- `.worktrees/packets/v2-replay/infra/NOTES.md`, `review-r2-neon.md`, `RESULTS-r1.md`, `RESULTS-r2.md` (local).
