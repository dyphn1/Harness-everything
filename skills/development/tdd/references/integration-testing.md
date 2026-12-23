# Integration Testing Profile

Use `testProfile: "integration"` when behavior crosses a process, filesystem, database, network, queue, subprocess, or service boundary.

## Profile evidence (mandatory on scored path; contract-derived guide when report is N/A)

On the **full scored-report path**, every applicable class below (including repeated-run determinism, which cannot be N/A) must be declared and scored at 100%. On the **unscored (report N/A) path**, use these items to guide contract-derived evidence without creating JSON or running the scoring gate — mandatory acceptance criteria, connected boundary checks, and repeated-run determinism from clean equivalent state still apply, while setup and command-order tactics remain optional:

- Derive every expectation from the exact authoritative section, or record `INFERRED` and its basis.
- Exercise positive and negative boundary contracts, complete request/input validation, response/output schema and values, declared errors, cleanup/rollback, and applicable malformed or unsupported inputs.
- Run identical input at least twice from clean equivalent state.
- Compare exit status, error category, output, created/changed/deleted files, persistent state, events, logs, and external calls. Preserve specified ordering.
- Treat every mismatch as failure. Normalize only an `output.*` or `sideEffects.*` field whose variability is explicitly permitted by a cited authoritative section.

Use the narrowest real boundary that proves the contract. Do not replace the boundary with a mock and still call the result integration evidence. See [interface design](../guides/interface-design.md) and [deep-module guidance](../guides/deep-modules.md) as optional design tactics.

## Worked example: install and exercise a plugin (illustrative adaptation)

- **Intent and acceptance:** For #662, the owner required the global and project install recipes to work from an isolated home and project outside the checkout, invoke the copied router, and persist session and observation state. The router, hook scripts, and libraries must resolve from the same validated artifact; borrowing files from elsewhere fails the contract. See resolver fix `bfdf8a0f` and recipe fix `46985943`.
- **Boundary and outcomes:** Run the README recipe verbatim, launch the real OpenCode V2 host, and replay the same prompt at least twice from fresh equivalent home/project states. Compare exit status, router output, error category, `session.execution.succeeded`, observation callback, state files, and contents. The positive path expects the injected label contract, `workflow-run.json`, and an observation record. The negative control removes the bundle's `hooks/`: expect `router-unavailable (runtime-incomplete-hookScripts; count=1)` and no state writes. Check all required install and malformed/missing-artifact cases; repeated samples alone do not prove an invariant.
- **Evidence and controls:** `ci/hosts-opencode-install-recipe-packaging.test.js` is the deterministic connected check: the cleared record reports each global and project recipe ran twice, loaded the copied plugin, and checked router output. It does not confirm identical inputs and equivalent clean states, so verify those fixture conditions before counting the repeats; otherwise mark repeatability `UNCHECKED`. The coordinator-cleared #662 live run (OpenCode 2.4.1, macOS, long-lived server, fresh HOME) observed router injection and both persisted records; the removed-hooks control produced the declared warning without state. A unit-only pass proves neither installation nor host delivery. A passing mechanism suite without a live-host trace leaves delivery unchecked. Different outputs or effects across equivalent repeats fail. Cite the test and live-run identity; never claim a live run that was not executed.
- **Applicability and limits:** Required: the connected boundary, positive and negative cases, two equivalent repeats, complete determinate checks, and 100% of applicable evidence if scoring is selected. Advisory tactics: environment setup and command order. A user-visible degraded notice is inapplicable unless the source or user requires it; the cleared run did not observe one. Keep `tdd` required. Mark a full scored report “N/A” with a reason only when unnecessary; acceptance does not change. The plugin has no loader hook or protection against later file replacement.
