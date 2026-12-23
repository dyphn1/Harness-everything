# TDD — Core Discipline (Full Detail)

## Process & TDD Execution Flow

Follow the decision matrix below when conducting TDD:

```mermaid
flowchart TD
    Start["Trigger: Behavior-Change Step or Behavior-Preserving Refactor"] --> Kind{Change Kind}
    Kind -- Behavior-Preserving Refactor --> BaseGreen["Record Baseline GREEN & Invariant Tests"] --> Refactor
    Kind -- Missing / Incorrect Behavior --> Red["1. RED: Write Failing Unit/Integration Test"]
    Red --> TestRunner{Run Project Test Runner}

    TestRunner -- Setup / Fixture Error --> FixSetup["Fix Setup / Fixture (UNCHECKED, not RED)"] --> Red
    TestRunner -- Fails on Intended Assertion --> Green["2. GREEN: Write Minimal Code to Pass"]
    TestRunner -- Passes Immediately --> PassReason{Why Did It Pass?}
    PassReason -- Invalid Test / Assertion --> FixTest["Fix Test Logic / Assertions"] --> Red
    PassReason -- Acceptance Already Holds --> Reassess["Record Baseline GREEN & Reassess Mutation Need"]

    Green --> CheckPass{Re-run Identical Assertion & Regressions}
    CheckPass -- Tests Pass --> Refactor["3. REFACTOR: Clean Code & Verify Alignments"]
    CheckPass -- New evidence changes diagnosis --> ZoomOut["Optionally reassess with approach-reassess"]

    Refactor --> VerifyFinal["Re-run Regression / Invariant Tests & Mark Todo Complete"]
    VerifyFinal --> Done["TDD Cycle Complete"]
```

When this skill is loaded for missing or incorrect behavior, you MUST suppress the urge to write implementation code directly and follow RED → GREEN → REFACTOR. For a behavior-preserving refactor, verify baseline GREEN first, then refactor under regression and invariant tests without inventing a behavioral RED.

Select evidence against the authoritative acceptance before RED. Acceptance says what must be true; evidence shows whether it is true; templates and tactics suggest how to obtain that evidence. A focused RED → GREEN flip is sufficient only when it demonstrates the whole simple condition. If the condition is mechanically decidable (a specified output, invariant, schema, or finite case set), verify the complete condition by full case coverage or proof, even for a small change. Never replace an objective requirement with a subjective judgment or treat a passing finite suite as proof beyond its stated scope.

When the user, source, or selected workflow explicitly requires the full scored report, every applicable quality-model condition must pass at 100%. Otherwise record “Full scored report — N/A because …” in existing acceptance/evidence text or the stage pass condition with correlated check evidence. That N/A changes only whether the report is needed: it does not waive the required `tdd` binding, acceptance criteria, or verification. For less determinate design work, use suitable evidence, alternatives, and review without inventing an objective score.

Examples and selection cases are in the [quality model](quality-model.md).

## Reusable planning outline (illustrative)

Adapt these questions to the task; they are not a required step order or a fixed intent-to-gate table:

1. Trace the user and authoritative source requirements into observable acceptance criteria. Keep each required outcome explicit; a technique or report marked N/A does not waive acceptance.
2. For each criterion, state whether it is **required**, **advisory**, or **inapplicable**, with a reason for advisory or N/A. Preserve required user and source obligations.
3. Choose evidence that covers the whole condition. A focused RED → GREEN signal can suffice for a narrow behavioral defect. Exhaustive finite cases, invariants, schemas, and specified outputs need full coverage or proof, even when the change is small. Add relevant regressions and controls.
4. For a behavioral change, resolve test setup first, then compare the same assertion and input at RED and GREEN. Record the evidence source and any limits. For documentation-only work, record the pre-change source gap and post-change checks; do not invent a behavioral RED.
5. In the existing acceptance/evidence text, explain material adaptations and mark a full scored report “N/A” with its reason when it is not required. Required bindings and criteria still apply. Report missing gates or unchecked evidence as such; claim runtime enforcement only when a tested mechanism enforces it.

## Example: one narrow behavior change (illustrative)

For issue #664, the acceptance was that each workflow-disposition subcommand's `--help`/`-h` exits successfully, prints its required flags and a valid example, and does not change session state; invalid invocations remain nonzero. The required `tdd` binding stays in place. A full scored report is **N/A** because the bounded CLI contract is covered by the same-case RED → GREEN check, the complete required-flag matrix, and named regression suites. The N/A does not waive any of those checks or change acceptance.

The coordinator-verified packet records the RED at base `7a9004dd`: `node ci/mechanism-2as-workflow-disposition-help.test.js` failed with `AssertionError: plan --help exits successfully: [Workflow Disposition] unknown or incomplete argument: --help`. The same test passed at fix `79ef649d`; `ci/router-workflow-plan.test.js` and `ci/mechanism-2an-workflow-obligations.test.js` passed as regressions. This is a focused signal for the initial missing-help behavior, not proof of every possible help contract.

The later review found another required outcome: `blocked` help must include `--reason-code`, and `escaped` help must include `--reason-code` and `--scope`. That explicit source requirement made the original flip insufficient. The follow-up used a per-disposition matrix: omit each required flag and expect rejection, with valid controls accepted. When a source specifies finite outputs or required fields, check the complete set (or prove it); do not treat one representative signal as coverage. The cited RED/GREEN and regression results are coordinator-executed evidence; they do not establish behavior beyond those checks.

**Evidence Assertion (Law of Evidence Assertion - 證據斷言定律)**:
During each TDD phase (RED, GREEN, REFACTOR), you MUST present actual terminal test execution logs showing the exact test failure or pass. Claiming progress or success based on "assumed" passes is strictly PROHIBITED; you must assert outcomes with hard, objective evidence.

Acceptance criteria and required bindings are semantic obligations. Lifecycle hooks may observe them and issue reminders, but reminders do not generally block ordinary tools or Stop; claim runtime enforcement only for a tested mechanism that actually blocks that action. A missing reminder or state record does not make a semantic requirement optional.

Before calling a result RED, resolve its test dependencies and fixtures. A meaningful RED is a failure of the assertion for the intended missing or incorrect behavior; an unrelated setup failure is UNCHECKED, not RED. GREEN reruns the identical assertion for the same criterion and input, with relevant regression evidence. If the assertion changes, the original RED/GREEN pair no longer demonstrates recovery.

For completion summaries, distinguish verified evidence from failed and unchecked evidence. A missing required gate, an unrun check, setup failure, or failing required check/regression precludes verified completion. Preserve the blocking reason and its evidence. A completed repair is supported only when the same case passes under the same assertion and all other required obligations pass.

### 1. RED (Write a Failing Test — for Missing or Incorrect Behavior)
- **Action**: Before implementing the requested feature or bug fix, write the corresponding Unit Test or Integration Test in the test folder and resolve any setup/fixture issues (a setup error is `UNCHECKED`, not RED).
- **Validation**: Run the test to **ensure it fails on the intended assertion** (proving the test covers an actual unmet behavior, rather than a fake test or setup failure).
- **If the test passes immediately**: Do not alter assertions merely to manufacture RED. First check whether the test or fixture is invalid — if so, fix it and re-run RED. If the test is independently valid and acceptance already holds (e.g., an already-fixed bug), record baseline GREEN and reassess whether any mutation is needed.
- **Behavior-preserving refactor**: Do not invent a synthetic behavioral RED; record baseline GREEN before refactoring and post-change regression/invariant evidence afterward.

### 2. GREEN (Implement Minimal Code to Pass Test)
- **Action**: Switch to the implementation code and write the "minimum amount of code just enough to pass the test". Do not over-engineer or consider future extensibility at this stage.
- **Validation**: Run the test to ensure it passes.

### 3. REFACTOR (Refactor and Optimize)

**Code-Doc Alignment (Law of Code-Documentation Alignment - 程式碼與文件對齊定律)**:
In the REFACTOR phase, you MUST verify that the implemented code actually aligns with the documented contracts and doesn't contain hardcoded mocking to "finesse" or cheat the tests. Use the `todo-track` checklist items to audit that your implementation aligns 100% with the requirement specifications.

- **Action**: Under the safety net of passing tests, begin optimizing the code.
- Checks: Is the naming clear? Is there duplicated code? Can performance be improved? Does it comply with the project's Clean Code standards?
- **Validation**: After every modification, re-run the tests to ensure refactoring hasn't broken the original functionality.

## Voluntary Reassessment
During any TDD phase, an agent may choose `approach-reassess` when a result contradicts an assumption, exposes an unknown boundary, or leaves the next check unclear. Review the test, evidence, and attempted changes before selecting a next step. Continue when each iteration yields useful evidence and the next action remains justified; no count or report is required.
