---
id: E-0053
signature: hook-text-never-reaches-model
class: host-contract
title: "Hooks wrote their reminders where the host keeps them in the transcript, so the model never received them"
sites:
  - "hooks/scripts/workflow-stop-gate.js"
  - "hooks/scripts/verification-remind.js"
  - "hooks/scripts/workflow-remind.js"
  - "hooks/scripts/stage-contract-check.js"
  - "hooks/scripts/subagent-scope-check.js"
violates: "docs/hooks-safety: a reminder is there to reach the agent at the action"
scope: in
status: mechanism
mechanism_ref: ci/hooks-claude-delivery-class.test.js
episodes:
  - episode: 758-closing-reminders
    feature: "#758 closing reminders on Claude Code"
    date: 2026-12-25
    closed: true
    rounds:
      - round: 0
        change: null
        review: "coordinator reading of three live transcripts"
        result: "95 reminders in three sessions (43, 47 and 5) were stored as hook_success with empty content. The text went to stderr at exit 0."
      - round: 1
        change: "PR #759: the reminder uses additionalContext; three reminders with weak signals are no longer registered"
        review: "live run on macOS and an independent review"
        result: "An unchecked edit gives one reminder that the model sees."
  - episode: 760-multi-agent-warnings
    feature: "#760 three multi-agent hooks"
    date: 2026-12-25
    closed: true
    rounds:
      - round: 0
        change: null
        review: "class sweep after #758"
        result: "Three more registered hooks had the same defect."
      - round: 1
        change: "PR #763: the three warnings use additionalContext; a test states for every registered hook whether it speaks to the model"
        review: "live trace and four independent reviews"
        result: "Closed on Claude Code. The Codex side is #674 and still open."
  - episode: background-subagents
    feature: "scope check of subagents on Claude Code (checklist HF-66, HF-81)"
    date: 2026-12-30
    closed: false
    rounds:
      - round: 0
        change: null
        review: "live trace of the hook events, macOS, 2.1.358"
        result: "The Agent tool now returns at once (isAsync, async_launched), so PostToolUse compared the files before the subagent had written any. The gap was written down as a limit on 2026-12-26 and had become the normal case."
      - round: 1
        change: "The hook skips the early return, compares at SubagentStop, and the main session gets the text at its next event"
        review: "mechanism test with the order and fields of the trace"
        result: "The finding arrives once, and never at another subagent."
---

## Cue

A hook, a plugin or a script prints a text for the agent, and its test checks only that something was printed.

## What happened

The tests saw output, and the transcript showed the hook as successful. Nobody noticed that the same text came back at almost every stop without any effect.

## Lesson

- Name the channel that the host hands to the model. On Claude Code: `additionalContext`, or plain stdout at SessionStart and UserPromptSubmit only.
- Prove delivery with a live session in which the model repeats or uses the text. An entry in the transcript is no proof.
- A reminder that repeats without any reaction is a sign that it does not arrive.
- When one hook has the defect, check every registered hook at once.
- A right channel at the wrong moment is the same defect: check in a live trace that the event comes after the work it judges, and look again when the host changes its default.

## Evidence

- #758, #760, #674; PR #759, PR #763.
- Another product of the owner had the same defect with plain stdout at PreToolUse.
