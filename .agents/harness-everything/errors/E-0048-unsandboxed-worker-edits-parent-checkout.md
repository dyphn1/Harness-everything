---
id: E-0048
signature: unsandboxed-worker-edits-parent-checkout
class: write-set-overrun
title: "An unsandboxed opencode worker edited the coordinator's main checkout instead of its assigned --worktree"
sites:
  - "skills/workflow/harness-everything/scripts/dispatch.js (opencode runner, worker-writes report mode)"
  - "packet path passed as an absolute path inside the main checkout (.worktrees/packets/...)"
violates: 'P-634 packet: "Write-set: `README.md` only" in the assigned worktree; dispatch `--worktree` = throwaway clone `.worktrees/c-634`'
scope: in
status: open
mechanism_ref: null
episodes:
  - episode: 634-readme-edit-in-main-checkout
    feature: "#634 README post-install note (stage-1206-issues)"
    date: 2026-12-06
    closed: false
    rounds:
      - round: 0
        change: null
        review: coordinator
        result: "dispatch exited 0 and report-writer check passed (STATUS: DONE), but the clone `.worktrees/c-634` was clean and the main checkout showed ` M README.md`. The report says the gates ran 'on the main checkout'. The run log shows the worker opened the packet by its absolute main-checkout path first; whether opencode's working directory or the model's path choice caused the write is inconclusive. The coordinator moved the diff into a fresh worktree and restored main; no other file changed."
---

## Cue

An unsandboxed runner (opencode `--auto`) gets a packet whose path lies inside the coordinator's own checkout, and dispatch validates only the report.

## What happened

The P-634 worker edited `README.md` in the main checkout. Its assigned throwaway clone stayed clean. Dispatch and `report-writer check` both passed, so nothing flagged the miss; the coordinator found it only because `git status` on main was dirty.

## Lesson

- Copy the packet into the worker's worktree and point the worker at the relative copy; never hand an unsandboxed worker an absolute path inside another checkout.
- Before accepting any unsandboxed report, check both trees: the assigned worktree must show the write-set diff and the coordinator checkout must be clean.
- Mechanism candidate (not built): dispatch records `git status --porcelain` of the coordinator checkout before and after an unsandboxed run and fails the run on a new change.
