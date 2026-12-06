---
id: E-0032
signature: bulk-read-truncation-skips-records
class: process
title: "Workers bulk-read all E-*.md records in one call, tool output truncated the middle, and they skipped records"
sites:
  - ".agents/harness-everything/errors/E-*.md"
  - "coordinator packet error-ledger reading instructions"
violates: "Packet error-ledger instruction: read every E-*.md record before classifying findings."
scope: in
status: open
mechanism_ref: null
episodes:
  - episode: 453-p1-p2-bulk-read-truncation
    feature: "#453 packets P1 and P2"
    date: 2026-11-24
    closed: false
    rounds:
      - round: 0
        change: null
        review: "coordinator inspection of P1 and P2 reports"
        result: "Workers instructed to read every E-*.md performed a bulk read whose tool output truncated the middle of the set, skipping records; both reports admitted they did not open every E-*.md body."
      - round: 1
        change: "Packets instruct workers to read E-*.md one file per read (or one by one if a bulk read truncates) and list every E-id opened in the report"
        review: unknown
        result: "Mitigation added to packet instructions; no closing review is recorded, so the episode stays open."
  - episode: 1204b-stage-packets-bulk-read
    feature: "#459/#440/#610 stage-1204b packets"
    date: 2026-12-04
    closed: false
    rounds:
      - round: 0
        change: null
        review: "coordinator reading of P610a, P440, P440-fix, R440 and R610b reports and advisor answers"
        result: "The stage packets said only 'read EVERY E-*.md' without the round-1 one-file-per-read instruction; five one-shot workers and the advisor bulk-read, hit truncation, and reported E-0032 again; R610b did not finish the individual reads."
  - episode: 1205-590-stage-packets
    feature: "#590 topic layout stage-1205 packets"
    date: 2026-12-05
    closed: false
    rounds:
      - round: 0
        change: null
        review: "coordinator reading of r2, fx2, fx3, s1, s1l, so and sx-series reports"
        result: "Packets carried the one-file-per-read instruction and listed E-0032 by name; most workers still started with a bulk read, hit truncation, then re-read individually (self-reported), and r2 did not open every record before working."
  - episode: 1205-next-stage-packets
    feature: "#618/#621/#122/#402 stage-1205-next packets"
    date: 2026-12-06
    closed: false
    rounds:
      - round: 0
        change: null
        review: "coordinator reading of r-618, r-621, r-an122 and r-402a reports"
        result: "All four Codex one-shot packets carried the one-file-per-read instruction (`_common.md`); all four workers still began with a bulk read that truncated, then re-read individually (self-reported). The 402a worker disclosed it did not finish reading every record one per read before implementing."
  - episode: 1206-ledger-delivery-pilot
    feature: "E-0032 mechanism (PR #627) stage-1206 packets"
    date: 2026-12-06
    closed: false
    rounds:
      - round: 0
        change: null
        review: "coordinator reading of r-d32-1 report"
        result: "D32-1 packet said 'one file per command; never cat E-*.md'; the Codex worker still began with a bulk read that truncated, then re-read each record individually."
      - round: 1
        change: "PR #627: managed Codex dispatch snapshots the ledger into verified pages with nonce end markers and lists the page commands in the prompt"
        review: "coordinator reading of r-d32-2, r-g32-review and r-e8 reports (all launched through the PR #627 dispatch)"
        result: "All three workers read all 48 pages; each first batched several pages, the clipped output lacked end markers, and each re-read the affected pages individually before packet work. Truncation became visible instead of silent; batching itself persists. Owner-run live replay pending."
---

## Cue

A packet asks a worker to read a whole set of files (such as every `E-*.md` in the error ledger), and the worker combines them into one shell dump or bulk read whose tool output gets truncated in the middle.

## What happened

During #453 (packets P1 and P2), workers told to read every `E-*.md` ran a bulk read. Tool output truncation dropped the middle of the set, and the workers proceeded without opening the missing records. Two reports explicitly disclosed this ("did not open every E-*.md body" / "the full E-*.md dump was truncated … did not read every record").

## Lesson

- Read required ledger records one file per read (or fall back to one-by-one reads whenever a bulk read truncates); never treat a truncated dump as having read the whole set.
- Packets that require reading a whole file set should state "one file per read (one by one if a bulk read truncates)" and ask the report to list every ID opened.

## Evidence

- stage-1205-next (2026-12-06): four of four packets repeated the bulk read despite the packet line; prose instruction alone has not converged after four episodes. Candidate mechanism for the advisor/owner (not in place): the dispatcher supplies the ledger to the worker in a form that cannot truncate silently (for example a per-record index the worker must echo back), instead of a prose instruction.

- stage-1206 (2026-12-06): with PR #627 delivery, workers still batch page reads, but every clipped page was detected by its missing end marker and re-read; the open question is whether batching needs a trace-backed gate (advisor-answer-1 §1, separate owner decision).

- #453 packets P1 and P2 reports (2026-11-24).
