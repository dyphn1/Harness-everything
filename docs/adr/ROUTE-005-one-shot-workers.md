---
id: ROUTE-005
status: accepted
---

# ROUTE-005 — Workers live for one task and are started by one command

> Retrospective record of a decision that already shipped (2026-12-04, extended 2026-12-08). The owner accepted it on 2026-12-24.

## Decision

- A worker, tester or reviewer reads one card, does the work, writes a report and stops. Only the advisor stays, because it holds the reasoning behind the design.
- `npm run dispatch` starts workers. The limits of each runner are data in the package, not knowledge in someone's memory.
- A dispatch succeeds only when the process ends without an error **and** leaves a new, valid report with `STATUS: DONE`. A valid `STATUS: BLOCKED` report is a separate result. Anything else is a failed run and starts again fresh.
- Workers never write to Git or GitHub. The coordinator does, and runs the full test suites.
- A recognised raw runner command in the shell tool of Claude Code gets a reminder, not a block.

## Why

Splitting work saves money only when each part carries little extra context ([multi-agent](../multi-agent/README.md)). Runner limits were kept in the private memory of one coordinator, so the next one repeated the same mistakes ([#610](https://github.com/dyphn1/Harness-everything/issues/610)). Agents with the plugin installed did not find the command and started runners by hand ([#647](https://github.com/dyphn1/Harness-everything/issues/647)).

## Rejected alternatives

- **Document the limits only.** The same slips returned with each new coordinator.
- **Resume a stalled worker.** Its state is unknown.

## Limits

- OpenCode and Antigravity have no proven sandbox. They work in throwaway clones.
- Unfinished work of a stopped worker is not saved ([#661](https://github.com/dyphn1/Harness-everything/issues/661)), and nothing decides when to use a stronger model ([#660](https://github.com/dyphn1/Harness-everything/issues/660)).

## Evidence

- Rules: [multi-agent-roles.md](../multi-agent/multi-agent-roles.md).
- Tests: [team-worker-dispatch-behavior.test.js](../../ci/team-worker-dispatch-behavior.test.js), [hooks-dispatch-remind-behavior.test.js](../../ci/hooks-dispatch-remind-behavior.test.js).
