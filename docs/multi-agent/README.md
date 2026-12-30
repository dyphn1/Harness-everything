# Multi-Agent Work

Splitting work saves money only when each part goes to a model of the right size and carries little extra context. Most agents therefore live for one task: they read a card, do the work, write a report and stop. Only the advisor stays, because it holds the reasoning behind the design.

A good card gives five things: **limits, the finish line, references, where to look up errors, and the whole picture** that explains why this part matters.

## How it works today

| Document | Read it for |
| --- | --- |
| [multi-agent-roles.md](multi-agent-roles.md) | Every role, its limits, dispatch and monitoring |
| [Hand-off files](../routing-workflow/workflow-runtime.md#agent-hand-off-files) | The generated header that carries a task to another agent |
| [agent-workspace-scaffold.md](../skills/catalog/agent-workspace-scaffold.md), [worktree-isolate.md](../skills/catalog/worktree-isolate.md) | Setting up a workspace and isolating changes |

`harness dispatch` starts a worker with its limits in any Git project, and tells it how the report ends. The worker gets a few lines instead of the routing text, because the workflow belongs to the coordinator. `harness report` writes and checks a report, and `harness dispatch explain <runner>` lists what a runner can and cannot do. Codex sometimes writes its report and never exits; the dispatcher ends it when the report has its status line and has not changed for a minute. A worker in a sandbox cannot close a card, so the sender runs `harness verify --item <id>` afterwards.

**Matching work to a worker.** These are the author's observations. Models change quickly, so the table describes traits, not names.

| Trait | Suitable work | What the card must supply |
|---|---|---|
| Cheap, reasons well, but overthinks and is slow | Implementation that needs reasoning | The whole picture and clear limits |
| Fast, reasons less deeply | Single fixes, documents, scripts | A small scope with a clear answer |

## Known limits

- **Fix in V1:** Cards often lack the whole picture. The [work board](../state-loop/README.md#the-work-board) can supply it and the hooks deliver the current card on Claude Code and Codex. It has been used on seven real cards, on Claude Code only.
- **Moved to V2:** Unfinished work of a stopped worker is not backed up.
- **Moved to V2:** Nothing decides when to move a failing task to a stronger worker.

What was tried before is in [history.md](history.md).

## Open work

| Issue | Subject |
| --- | --- |
| [#661](https://github.com/dyphn1/Harness-everything/issues/661) | feat(git): durable worker WIP - remote backup branches, unpushed check before worktree removal, branch cleanup after merge |
| [#660](https://github.com/dyphn1/Harness-everything/issues/660) | feat(dispatch): escalation ladder with attempt budget, assignment check and strength-ordered handoff |
| [#659](https://github.com/dyphn1/Harness-everything/issues/659) | feat(workflow): role contract for coordinator, advisor, reviewer and worker, with test-scope boundaries |
| [#544](https://github.com/dyphn1/Harness-everything/issues/544) | follow-up(dispatch): classify the real agy quota-exhaustion shape in c8 |
