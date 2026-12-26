---
id: E-0045
signature: worker-label-before-status
class: process
title: "A Codex worker emitted the host turn-label line before its STATUS line, so dispatch rejected a valid report"
sites:
  - "coordinator packet Rules section (worker final message)"
  - scripts/report-writer.js
violates: "Raw Codex output contract: at most one host label, only at EOF after the terminal STATUS line (report-writer stage 1). The normalized report then carries no host label and exactly one column-zero terminal STATUS line (stage 2)."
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
        review: "C8 dispatch results REPORT_INVALID on the C2 and S1 packets (`report-writer: host label is allowed only once at EOF`); summary in https://github.com/dyphn1/Harness-everything/pull/617#issuecomment-7437749800"
        result: "The worker followed the repository's turn-label rule and printed `<!-- harness-label … -->` before `STATUS: DONE`; the work itself was complete. The coordinator stripped the label and rebuilt the report with `report write --from-codex-output`."
      - round: 1
        change: "Every later #590 packet said: do not emit any harness-label line"
        review: "dispatch results of every later Codex packet in the stage, summarized in https://github.com/dyphn1/Harness-everything/pull/617#issuecomment-7437749800"
        result: "37 later Codex dispatches: 33 DONE and 4 valid BLOCKED reports, 0 REPORT_INVALID."
  - episode: 1206b-633-fenced-final-message
    feature: "#633 review-F1 repair packet P-633-fx1 (stage-1206b)"
    date: 2026-12-06
    closed: true
    rounds:
      - round: 0
        change: null
        review: "C8 dispatch result REPORT_INVALID (`Codex output must end with STATUS: DONE ...`), https://github.com/dyphn1/Harness-everything/pull/643#issuecomment-7460227679"
        result: "The worker wrapped its whole final message in a Markdown code fence, so the closing fence and a trailing label followed `STATUS: DONE`. The work was complete; the coordinator stripped only the fence and label and rebuilt the report."
      - round: 1
        change: "Every later packet in the stage said: final message plain Markdown, no code fence, last line exactly STATUS"
        review: "dispatch results of the later Codex packets in the stage"
        result: "8 later Codex dispatches returned valid reports, 0 REPORT_INVALID."
  - episode: 763-bold-status-and-two-labels
    feature: "independent reviews of PR #763"
    date: 2026-12-26
    closed: true
    rounds:
      - round: 0
        change: null
        review: "dispatch results of two Codex reviews"
        result: "Two complete reports were refused: `Codex output must end with STATUS` and `host label is allowed only once at EOF`. The coordinator recovered the text by hand."
      - round: 1
        change: "4ec56ebe: the dispatcher accepts a bold status line and a status after the host label"
        review: "the later Codex reviews of the day"
        result: "Valid reports pass."
---

## Cue

A one-shot worker runs inside a repository whose AGENTS.md requires a hidden turn-label line at the end of every turn, and its packet requires a final `STATUS:` line.

## What happened

On 2026-12-05 the S1 worker ended its final message with the harness label and then `STATUS: DONE`. The report writer accepts the label only as the last line, so dispatch returned `REPORT_INVALID` although every named check had passed.

## Lesson

The report writer applies two contracts in sequence, and a worker can violate the first while its work is valid:

1. **Raw output** (what the worker prints): one terminal `STATUS:` line; a host label is allowed only once, at EOF, after that line. The writer strips that label.
2. **Normalized report** (what the coordinator accepts): no host label at all, and exactly one column-zero terminal `STATUS:` line.

The failure is a label printed *before* `STATUS:`, which breaks contract 1. Until the writer or dispatch strips a pre-STATUS label, packets for one-shot workers say "do not emit any harness-label line". A rejected report with valid work is recovered with `report write --from-codex-output` after removing only the label line; keep the raw output.

## Evidence

- Durable summary (diagnostic, recovery check, later dispatch counts): https://github.com/dyphn1/Harness-everything/pull/617#issuecomment-7437749800
- Related, not this class: the same stage saw a `dispatch lint` false positive (`REPORT_SELF_WRITE`) when a packet named an anchor file `r-*-report.md`; renaming the anchor cleared it.

## Episode 2 (2026-12-06, #633 F1 repair)

Same raw-output contract, new spelling: a code fence around the final message instead of a label before `STATUS:` (PR #643 c7460227679). Packets now also say "no code fence". If it recurs, the mechanism candidate is for the writer or dispatch to strip one enclosing fence the same way it strips a trailing label.

## Episode 2026-12-26 (PR #763)

Two more spellings of the same contract. The dispatcher now accepts them, so the mechanism that the second episode proposed exists for these forms.
