---
id: E-0050
signature: packet-not-preflighted
class: process
title: "A dispatched packet named inputs that were never copied or a verification command that did not run, so the worker blocked and was re-dispatched"
sites:
  - "coordinator packet assembly (copy step and Verification section)"
  - ".worktrees/packets/v2-slice1/items/ (local)"
violates: "Coordinator dispatch rule: the packet must state the scope anchor, write-set, gate and required verification commands; a worker cannot start on inputs it does not have."
scope: in
status: open
mechanism_ref: null
episodes:
  - episode: 688-card-e-missing-inputs
    feature: "#688 v2 Slice 1 card E (experience migration)"
    date: 2026-12-19
    closed: true
    rounds:
      - round: 0
        change: null
        review: "worker report (agy neon), STATUS: BLOCKED"
        result: "The copy of SPEC.md and anchor.md was chained after a `gh issue view` that failed inside a local clone (no GitHub remote), so the packet pointed at files that were not there. One full dispatch was spent on discovering it."
      - round: 1
        change: "coordinator copied the inputs, checked `ls .w`, re-dispatched fresh"
        review: "attempt 2 report STATUS: DONE"
        result: "Closed."
  - episode: 688-card-c-invalid-gate-command
    feature: "#688 v2 Slice 1 card C (hook adapter)"
    date: 2026-12-19
    closed: true
    rounds:
      - round: 0
        change: null
        review: "worker report (Luna high), STATUS: BLOCKED"
        result: "The card's gate said `node --test v2/test/` must be green; Node 24 treats a directory argument as a module path and fails, so the worker read the gate as unmet and made no edits. The coordinator had never run the command itself."
      - round: 1
        change: "gate rewritten to `node --test v2/test/*.test.js` with the coordinator's verified result quoted"
        review: "attempt 2 report STATUS: DONE"
        result: "Closed."
  - episode: ln1b-inputs-outside-sandbox
    feature: "v2 live-noise class fix (PR #696)"
    date: 2026-12-19
    closed: true
    rounds:
      - round: 0
        change: null
        review: "worker report (Luna high), STATUS: BLOCKED"
        result: "The packet pointed at `.worktrees/packets/v2-live-noise/LN-1.md` and the review file, which sit outside the worker's sandboxed worktree, so Luna could not confirm its gate and made no edits."
      - round: 1
        change: "inputs copied into the worktree's `.w/` and the gate quoted as met; re-dispatched fresh"
        review: "attempt 2 STATUS: BLOCKED again with no edits (worker stopped after reading the ledger); the coordinator implemented the fix RED-first and neon re-reviewed"
        result: "Closed via PR #696."
---

## Cue

You are about to dispatch a packet: it names input files, a gate, or verification commands.

## Lesson

- Run the packet's own gate and verification commands once in the target tree before dispatch, and quote the result in the gate ("met at <sha>: …").
- After copying inputs, list the packet directory (`ls .w`) and check every file the packet names exists. Never chain the copy after a command that can fail for unrelated reasons.

## Evidence

- `.worktrees/packets/v2-slice1/E-report-attempt1.md`, `C-report-attempt1.md` (local).
