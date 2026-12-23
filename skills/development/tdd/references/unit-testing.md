# Unit Testing Profile

Use `testProfile: "unit"` when the behavior remains inside one process and has no real filesystem, database, network, queue, subprocess, or service boundary.

## Profile evidence (mandatory on scored path; contract-derived guide when report is N/A)

On the **full scored-report path**, every applicable class below must be declared and scored at 100% (with reasoned N/A for inapplicable classes). On the **unscored (report N/A) path**, use these items to guide contract-derived evidence without creating JSON or running the scoring gate — mandatory acceptance criteria and complete finite/boundary coverage still apply, while test helpers, layout, and mocking tactics remain optional:

- Derive expected behavior from the exact authoritative section, or record `INFERRED` and its basis.
- Cover every supported and rejected equivalence partition exposed by the unit.
- Validate applicable required/optional/omitted/empty/null/min/max/boundary inputs.
- Assert output value, type, schema/shape, required and prohibited fields, and absence of side effects where applicable.
- Test each declared error type/code/message and cleanup guarantee; mark a whole dimension N/A only when the unit has no such contract.
- Cover malformed, unknown, extra, unsupported, out-of-range, duplicate, and wrong-type inputs only where the unit accepts that input class. Record reasoned N/A for the rest.
- Mark integration determinism N/A with a reason (on the scored path). Ordinary repeatability remains the project test runner's responsibility.

Test observable behavior through the public interface. Use [tests guidance](../guides/tests.md) and [mocking guidance](../guides/mocking.md) as optional tactics; isolate external boundaries instead of selecting this profile for code that actually crosses them.

## Example: contained runtime artifact (illustrative adaptation)

**Intent and acceptance.** In the #662 artifact-root fix, the owner required router, hook, and library paths to resolve against one validated artifact, without silently borrowing runtime files from elsewhere. Treat this as a boundary invariant: every declared escape form is rejected, an in-artifact control is allowed, and no outside target is executed or otherwise changes observable state.

**Select evidence for the whole boundary.** The actual artifact scan crosses the filesystem, so verify it with an integration-style fixture matrix, not a unit profile alone. Cover an escaping file link, linked directory, linked library, broken link, and cycle as rejection cases; include an in-root link and healthy source and flat bundles as permitted controls. Observe that the outside sentinel is untouched and that a later prompt does not trigger another scan. A passing escaping-file case with any other boundary unchecked is not completion: the finite acceptance set is only established when every listed case passes (or a sound proof covers it).

**Historical execution (coordinator-cleared S2).** Packet #662, fix `089f0219` (test instrumentation `013066a6`), used `ci/hosts-opencode-artifact-root-packaging.test.js`. On the base, the same test failed with `AssertionError: runtime directories should be scanned at entry load`; at the fix it passed the rejection cases, permitted controls, and no-rescan check. This is the recorded RED/GREEN and regression evidence; the adaptations above describe how to preserve that evidence in a plan, not additional executed tests. The recorded residual limits are later file replacement and the absence of a loader hook.

**Required scored unit slice (illustrative; not the #662 filesystem test).** Assume the source explicitly requires a full scored report for a pure resolver helper. Its contract declares role `{router, hook, library}` × already-resolved target `{inside validated root, outside}` as its complete input domain; require all six cells, accepting the three inside targets and rejecting the three outside targets. Check output type/shape and no side effects. If the public type contract excludes omitted, null, malformed, or unknown-role values, record each as reasoned N/A; otherwise add its cases. Under `testProfile: "unit"`, integration determinism is N/A because this helper is synchronous, in-process, and reads no real filesystem, database, network, queue, subprocess, or service. Error/cleanup checks are N/A only if the declared contract has no errors or cleanup behavior. Every applicable check must score 100%; this unit slice does not replace the filesystem integration matrix for symlink resolution.
