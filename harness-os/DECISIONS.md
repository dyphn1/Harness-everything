---
description: Design decisions taken while building the Harness OS skeleton, each with its reason. Decisions here can be revisited; the four floors cannot.
---

# Harness OS skeleton — decisions

The v2 design pre-approved on-topic choices. These are the ones the skeleton had to make, with the reason for each.

| # | Decision | Reason |
| --- | --- | --- |
| 1 | New top-level `harness-os/`, nothing wired into `hooks/`, `skills/`, `scripts/` or `plugins/` | Keeps current behaviour byte-for-byte; a test fails if the runtime starts requiring it. Waves switch over one at a time after shadow mode. |
| 2 | Built on `claude/iterative-single-step-signals` | Its content-free fact classifier and closed skip reasons are the seed of the recorder. `hosts/tool-payload.js` reuses `classifyTool`, so the two recorders cannot disagree. |
| 3 | Ledger under `<git-common-dir>/harness-os/ledger/` | git never tracks its own directory, so floor 3 holds structurally for the ledger, not only by a check. |
| 4 | Checks bind to a tree hash computed in a throwaway index | Fixes P4 (time-based freshness). Does not touch the user's index. A check that changes the tree binds to nothing. |
| 5 | Migrated facts get `tree: null`; a null tree never satisfies a gate | Old facts have no tree. They can inform a replay (`unobserved`) but must not become proof. |
| 6 | Predicates return `true`, `false` or `unobserved` | Missing facts are unknown, never consistent. Same rule as the reference branch's `consistency`. |
| 7 | The controller maps runtime step ids to spec steps by type | Current plans name steps freely (`Step 1`); the spec names them by role. Mapping by type lets old runs replay without rewriting them. |
| 8 | A skippable step the plan never entered is not a divergence; a required one is | Leaving out an optional step is the plan's choice. Leaving out verification is not. |
| 9 | No-progress = the same failing tree checked again with no change; it escalates, never locks | Decision 1 of v2 (no Rule-of-3, #394). Options are stronger model, zoom-out, declare blocked. |
| 10 | Git floor blocks by default once installed; `HARNESS_OS_GIT_FLOOR=report` for shadow | It only runs where someone installed it. Floor 2 says required gates are 100%, and the phase-0 bar is measured in report mode first. |
| 11 | Private-data rule applies only in repos marked `harness-os.visibility=public` | The same gate must run in the private data repo, where those paths are legitimate. |
| 12 | Events are content-free by schema (`additionalProperties: false`) | A free-text field cannot be added by accident; `command`, `path`, `output` are rejected outright. |
| 13 | Own small JSON Schema validator; unsupported keywords are rejected | The package has no runtime dependencies. Rejecting unknown keywords stops a schema from looking stricter than it is enforced. |
| 14 | Stubs throw `NotImplementedError(phase)`; tests check every phase exists | A silent stub would look like a working gate or replay, which is the failure the design removes. |
| 15 | Learning proposals: only `approved` applies, approval needs a named human and time, and the result must still pass spec checks | Floor 4, and a proposal can never make verification skippable. |
| 16 | Language detector is script-based and only tags events | Routing by substring is what v2 removes; the detector never routes, it only feeds parity metrics. |
| 17 | Museum cases are synthetic | Real runs are company data (floor 3). Real #687 cases go to the private repo in phase 1. |
| 18 | One contract test entry point `ci/mechanism-hos-skeleton.test.js` | Picked up by the existing mechanism suite, so `npm test` covers the skeleton with no change to the runner. |
