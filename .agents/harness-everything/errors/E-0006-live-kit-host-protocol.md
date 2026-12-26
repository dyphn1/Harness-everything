---
id: E-0006
signature: live-kit-host-protocol-mismatch
class: live-harness
title: "Operator live-run kits repeatedly mismatched the real host and provider protocol"
sites:
  - "live operator kit (watcher, run script, prompts, agent definitions)"
  - hooks/scripts/lib/doc-reconciliation-provider.js
  - "opencode-plugin/index.mjs (OpenCode V2 event loop and router runtime, #397)"
  - "PR #448 enforcement handler (V2 lifecycle event/session-id translation)"
  - scripts/system-one-colab.js
  - ci/mechanism-system-one-colab.test.js
violates: "Advisor answer 13: \"Checks, final quality review, reconciliation and Stop | Execute and capture through the real host and shipped consumers.\""
scope: in
status: lesson
mechanism_ref: null
episodes:
  - episode: 341-e1-row17-live-kit
    feature: "#341 E1 row-17 live feasibility cycles (PR #393)"
    date: 2026-10-29
    closed: true
    rounds:
      - round: 0
        change: null
        review: live-run
        result: "Inventory path off by one directory; the watcher crashed before B"
      - round: 1
        change: "Path fixed"
        review: live-run
        result: "Watcher judged reviews at SubagentStop, 50-120 ms before the correlated Agent PostToolUse, so acceptance depended on timing"
      - round: 2
        change: "Wait for SubagentStop and the correlated Agent result"
        review: live-run
        result: "Checks invoked the repository copy of doc-check; the provider correctly rejected them as `implementation-not-installed`"
      - round: 3
        change: "Checks call the installed plugin's doc-check"
        review: live-run
        result: "Three separate check calls produced duplicate doc-lint/link-check events (`event-conflict`) and the final review bound ADR plus index (`scope-mismatch`)"
      - round: 4
        change: "One combined check; ADR-only review binding"
        review: live-run
        result: "Coordinator ran `find` for a mis-stated skill path; an unclassified coordinator shell counted as writer activity (`outline-writer-activity-ambiguous`)"
      - round: 5
        change: "Coordinator limited to Read and Agent; exact skill path supplied"
        review: live-run
        result: "Run 11 FEASIBLE; later the outline reviewer lacked the owner VERI-to-EVID provenance, fixed by giving it the decision text and pinned mapping"
  - episode: 397-opencode-v2-host-shape
    feature: "#397 OpenCode V2 observation (fix/397-opencode-router-node)"
    date: 2026-11-15
    closed: false
    rounds:
      - round: 0
        change: null
        review: live-run
        result: "Live O1 attempt on OpenCode 2.1.4 produced 0 host records. Traced to the router spawn using process.execPath, which is the opencode binary under Bun (O2)."
      - round: 1
        change: "O2 (input 2fa9d6d4): harnessRuntime() runs the router with node when process.versions.bun is set"
        review: unknown
        result: "Next host shape: V2 sends no session.idle. The turn ends on session.execution.succeeded, with the id at data.sessionID (O3)."
      - round: 2
        change: "O3 (input f7addfc0): the V2 loop resolves the session id from data.sessionID and treats session.execution.succeeded as a turn end"
        review: unknown
        result: "Next host shape: V2 context messages use type and content[], not role and parts (O4)."
      - round: 3
        change: "O4 rev 2 (input 9051c28e): assistantTextForCurrentTurn reads V2 type and content[] text items"
        review: unknown
        result: "The point rounds ended once a key-only trace of the real V2 shapes was recorded (per the 2026-11-15 test-oracle lesson). That trace is not a closing review and the packet sources do not re-record it, so the episode stays closed false."
  - episode: 448-v2-consumer-translation
    feature: "#448 V2 consumer translation (owner review round 2)"
    date: 2026-11-15
    closed: false
    rounds:
      - round: 0
        change: null
        review: "owner review round 2 of PR #448"
        result: "The V2 lifecycle event and session id were not translated for the enforcement handler (one of two owner-round-2 P1s; the stale-binding P1 is recorded on E-0001)."
      - round: 1
        change: "Commit 5371ead2: translate the V2 lifecycle event and session id for the enforcement handler"
        review: unknown
        result: "Fixed on the branch. No closing review is recorded, so the episode stays open."
  - episode: 564-colab-cli-host-protocol
    feature: "#563/#564/#567 Colab CLI host protocol (PR #564, PR #569)"
    date: 2026-11-29
    closed: true
    rounds:
      - round: 0
        change: null
        review: "real Colab run (`s1-2026-11-29`) and host protocol probing"
        result: "Against `google-colab-cli` (0.8.0), `scripts/system-one-colab.js` (`e7e45fd4`) hit host-protocol mismatches: `colab exec` exits 0 even when the remote script fails, `colab upload` into missing remote directories returns HTTP 500, and `colab exec --timeout` counts kernel-silence seconds (default 30 s) so the silent trainer subprocess died with `TimeoutError` (`remote-status-missing`). Coordinator also noted `colab run` sends only the script."
      - round: 1
        change: "PR #564 `8fd8baa5` (pre-create remote dirs, verify stage from downloaded `remote-status.json` with SHA-256), `47f29dfc` (invocation-bound status and atomic publish), `573c4512` (`--timeout 3600` plus fake-CLI silence-timeout enforcement); PR #569 `ac802b7f` (bind remote file hashes into `resource-guard.json`)."
        review: "colab mechanism tests and PR #564 (`43ccfdee`) / PR #569 (`64412f6d`) merges"
        result: "Colab launcher and fake-CLI fixture match host protocol behavior; episode closed."
  - episode: 1206b-e0032-invented-wrapper
    feature: "E-0032 ledger digest gate (stage-1206b, branch feat/e0032-ledger-digest-gate)"
    date: 2026-12-06
    closed: false
    rounds:
      - round: 0
        change: null
        review: "independent review R1 of cede034f (executed)"
        result: "The gate classified page reads by parsing model-written shell text; a NODE_OPTIONS preload prefix ran work first and still counted as a read (false DONE)."
      - round: 1
        change: "9f8def62: accept only a byte-identical `const r=await tools.exec_command({cmd:...});text(r.output);` wrapper; fixtures generated in that invented form"
        review: "coordinator managed live replay with the repaired prompt (executed), https://github.com/dyphn1/Harness-everything/issues/402#issuecomment-7460207290"
        result: "The live model wrote its own JS wrapper (single quotes, max_output_tokens), so every conforming read was rejected (49/49 LEDGER_DELIVERY_INCOMPLETE) although all 49 pages were delivered before the first non-read call. Stopped at the loop budget; owner decision pending."
  - episode: skill-probe-step-limit
    feature: "check of all skills with `claude -p`"
    date: 2026-12-25
    closed: true
    rounds:
      - round: 0
        change: "sessions with a limit of 3 steps"
        review: "coordinator reading of the sessions"
        result: "Most sessions were cut off while they still read files, so working skills looked as if they had no effect."
      - round: 1
        change: "9 steps, with the model that is really used"
        review: "the same skills again"
        result: "The skills start."
---

## Cue

A live host run fails or stalls on something the product handled correctly: a path, an ordering assumption, which binary a command invokes, a coordinator tool call, or evidence a reviewer was never shown.

## What happened

Roughly eight live Claude Code runs of the row-17 feasibility cycle were consumed by kit defects, each a different signature, before the product's own blockers were isolated. A dry check without the host could not see any of them because they depend on real hook ordering, permission rules, provider registration and reviewer context.

## Lesson

Before spending a live run, preflight the kit against the shipped consumers: resolve every planned command with `resolveDocCheckInvocation`, validate commit messages with commitlint, confirm each referenced path exists, and wait on correlated host events rather than the first one. Give reviewers the authoritative provenance they need to verify claims. The coordinator in a live session uses only tools whose writer classification is known.

## Evidence

- #341, PR #393; stage-1 verdict run 11 (FEASIBLE) after runs 1-10.

## Episode 2 (2026-11-15, #397)

Three host-shape findings after discovery: the router runtime under Bun, the V2 turn-end event, and the V2 message shape. The lesson above applies as written. Record one live trace of the real shapes before writing the fix packet.

## Episode 3 (2026-11-15, PR #448)

The owner's round-2 review of PR #448 found the V2 lifecycle event and session id untranslated for the enforcement handler; fixed in `5371ead2`. Second owner round in this V2 class. The lesson above applies as written: translate the real host shapes at every consumer, including the enforcement handler.

## Episode 4 (2026-11-29, PR #564 / PR #569)

The initial Colab launcher (`e7e45fd4`) assumed standard CLI exit/upload/timeout semantics, while `google-colab-cli` exits 0 when a remote `exec` script fails, returns HTTP 500 when uploading into missing remote directories, aborts `exec` after 30 s of kernel silence (`--timeout`), and sends only the script on `colab run`. Fixed across `8fd8baa5`, `47f29dfc`, `573c4512` (PR #564, merged `43ccfdee`) and hardened in `ac802b7f` (PR #569, merged `64412f6d`), with fake-CLI silence enforcement in `ci/mechanism-system-one-colab.test.js`.

## Episode 5 (2026-12-06, E-0032 digest gate)

The fixtures encoded an invented Codex code-mode wrapper instead of the live shape, so the repaired audit rejected every real read (#402 c7460207290). Both rounds decided what the host executed from model-authored text. The lesson above applies as written: record one live trace of the real shapes (here the `custom_tool_call` input and the host `CommandExecution` items) and build the fixtures from it before writing the fix.

## Episode 2026-12-25 (skill probes)

The product was right and the probe was too short. Before a result "no effect" counts, check that the session ended by itself and not at a limit.
