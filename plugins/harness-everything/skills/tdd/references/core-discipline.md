# TDD — Core Discipline (Full Detail)

## Process & TDD Execution Flow

Follow the decision matrix below when conducting TDD:

```mermaid
flowchart TD
    Start[Trigger: Tier 2 Feature / Bugfix Task] --> Red[1. RED: Write Failing Unit/Integration Test]
    Red --> TestRunner{Run Project Test Runner}

    TestRunner -- Tests Fail as Expected --> Green[2. GREEN: Write Minimal Code to Pass]
    TestRunner -- Tests Unexpectedly Pass --> FixTest[Fix Test Logic / Assertions] --> Red

    Green --> CheckPass{Re-run Test Runner}
    CheckPass -- Tests Pass --> Refactor[3. REFACTOR: Clean Code & Verify Alignments]
    CheckPass -- New evidence changes diagnosis --> ZoomOut[Optionally reassess with zoom-out]

    Refactor --> VerifyFinal[Re-run Tests & Mark Todo Complete]
    VerifyFinal --> Done[TDD Cycle Complete]
```

When this skill is loaded, you MUST suppress the urge to write implementation code directly, and strictly follow these three phases.

Select evidence against the authoritative acceptance before RED. Acceptance says what must be true; evidence shows whether it is true; templates and tactics suggest how to obtain that evidence. A focused RED → GREEN flip is sufficient only when it demonstrates the whole simple condition. If the condition is mechanically decidable (a specified output, invariant, schema, or finite case set), verify the complete condition by full case coverage or proof, even for a small change. Never replace an objective requirement with a subjective judgment or treat a passing finite suite as proof beyond its stated scope.

When the user, source, or selected workflow explicitly requires the full scored report, every applicable quality-model condition must pass at 100%. Otherwise record “Full scored report — N/A because …” in existing acceptance/evidence text or the stage pass condition with correlated check evidence. That N/A changes only whether the report is needed: it does not waive the required `tdd` binding, acceptance criteria, or verification. For less determinate design work, use suitable evidence, alternatives, and review without inventing an objective score.

Examples and selection cases are in the [quality model](quality-model.md).

**Evidence Assertion (Law of Evidence Assertion - 證據斷言定律)**:
During each TDD phase (RED, GREEN, REFACTOR), you MUST present actual terminal test execution logs showing the exact test failure or pass. Claiming progress or success based on "assumed" passes is strictly PROHIBITED; you must assert outcomes with hard, objective evidence.

Acceptance criteria and required bindings are semantic obligations. Lifecycle hooks may observe them and issue reminders, but reminders do not generally block ordinary tools or Stop; claim runtime enforcement only for a tested mechanism that actually blocks that action. A missing reminder or state record does not make a semantic requirement optional.

Before calling a result RED, resolve its test dependencies and fixtures. A meaningful RED is a failure of the assertion for the intended missing or incorrect behavior; an unrelated setup failure is UNCHECKED, not RED. GREEN reruns the identical assertion for the same criterion and input, with relevant regression evidence. If the assertion changes, the original RED/GREEN pair no longer demonstrates recovery.

For completion summaries, distinguish verified evidence from failed and unchecked evidence. A missing required gate, an unrun check, setup failure, or failing required check/regression precludes verified completion. Preserve the blocking reason and its evidence. A completed repair is supported only when the same case passes under the same assertion and all other required obligations pass.

### 1. RED (Write a Failing Test)
- **Action**: Before implementing the requested feature or Bug fix, write the corresponding Unit Test or Integration Test in the test folder.
- **Validation**: Run the test to **ensure the test fails** (this proves the test actually covers unimplemented functionality, rather than being a fake test).
- **Note**: If the test passes immediately, it means your test is wrong or the Bug doesn't actually exist. You must fix the test.

### 2. GREEN (Implement Minimal Code to Pass Test)
- **Action**: Switch to the implementation code and write the "minimum amount of code just enough to pass the test". Do not over-engineer or consider future extensibility at this stage.
- **Validation**: Run the test to ensure it passes.

### 3. REFACTOR (Refactor and Optimize)

**Code-Doc Alignment (Law of Code-Documentation Alignment - 程式碼與文件對齊定律)**:
In the REFACTOR phase, you MUST verify that the implemented code actually aligns with the documented contracts and doesn't contain hardcoded mocking to "finesse" or cheat the tests. Use the `todo-driven-workflow` checklist items to audit that your implementation aligns 100% with the requirement specifications.

- **Action**: Under the safety net of passing tests, begin optimizing the code.
- Checks: Is the naming clear? Is there duplicated code? Can performance be improved? Does it comply with the project's Clean Code standards?
- **Validation**: After every modification, re-run the tests to ensure refactoring hasn't broken the original functionality.

## Voluntary Reassessment
During any TDD phase, an agent may choose `zoom-out` when a result contradicts an assumption, exposes an unknown boundary, or leaves the next check unclear. Review the test, evidence, and attempted changes before selecting a next step. Continue when each iteration yields useful evidence and the next action remains justified; no count or report is required.
