---
id: E-0045
signature: worker-label-before-status
class: process
title: "A Codex worker emitted the host turn-label line before its STATUS line, so dispatch rejected a valid report"
sites:
  - "coordinator packet Rules section (worker final message)"
  - scripts/report-writer.js
violates: "Report contract: exactly one column-zero terminal STATUS line; the host label is allowed only once at EOF."
scope: in
status: lesson
mechanism_ref: null
episodes:
  - episode: 1205-590-s1-label-before-status
    feature: "#590 S1 packet (stage-1205)"
    date: 2026-12-05
    closed: true
    rounds:
      - round: 0
        change: null
        review: "C8 dispatch result REPORT_INVALID (`report-writer: host label is allowed only once at EOF`)"
        result: "The worker followed the repository's turn-label rule and printed `<!-- harness-label … -->` before `STATUS: DONE`; the work itself was complete. The coordinator stripped the label and rebuilt the report with `report write --from-codex-output`."
      - round: 1
        change: "Every later #590 packet said: do not emit any harness-label line"
        review: "coordinator report checks on s1l, sg/se/so, SR×4, sd, sx-series, fx4/fx5 and six review packets"
        result: "No recurrence in 20+ later Codex reports."
---

## Cue

A one-shot worker runs inside a repository whose AGENTS.md requires a hidden turn-label line at the end of every turn, and its packet requires a final `STATUS:` line.

## What happened

On 2026-12-05 the S1 worker ended its final message with the harness label and then `STATUS: DONE`. The report writer accepts the label only as the last line, so dispatch returned `REPORT_INVALID` although every named check had passed.

## Lesson

Two end-of-message contracts collide in worker output. Until the report writer or dispatch strips a pre-STATUS label, packets for one-shot workers say "do not emit any harness-label line". A rejected report with valid work is recovered with `report write --from-codex-output` after removing only the label line; keep the raw output.

## Evidence

- Executed: `.worktrees/packets/stage-1205-590/s1-dispatch-result.json` (`REPORT_INVALID`), raw output and rebuilt `r-s1-report.md` (`report check`: valid).
- Related, not this class: the same stage saw a `dispatch lint` false positive (`REPORT_SELF_WRITE`) when a packet named an anchor file `r-*-report.md`; renaming the anchor cleared it.
