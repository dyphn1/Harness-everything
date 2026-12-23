# Workflow: Test-Driven Development (TDD)

> Enforces the classic Red-Green-Refactor development cycle. Crucially, this is NOT a linear process. It is a loop driven by terminal exit codes.

---

## 1. Skill Behavior Workflow

This section visualizes the script-gated reality of TDD. The AI cannot progress to the next phase until the terminal script explicitly confirms the state.

```mermaid
graph TD
  Start([Identify Feature / Bug]) --> DesignInterface["Design interface & contract"]
  DesignInterface --> WriteTest["Write unit/integration tests first"]
  
  WriteTest --> RunRed["Try: Run tests (EXPECT FAILURE)"]
  RunRed --> AssertRed["Assert: Present terminal logs as evidence (Law 4)"]
  AssertRed --> VerifyRed{Gate: Exit Code 1?}
  VerifyRed -->|Exit 0: Fake Test| FixTest["Reflect: Test is broken/fake. Fix it."]
  FixTest --> RunRed
  
  VerifyRed -->|Exit 1: True Red| WriteCode["Write minimal code to pass test"]
  
  WriteCode --> RunGreen["Try: Run tests (EXPECT SUCCESS)"]
  RunGreen --> AssertGreen["Assert: Present terminal logs as evidence (Law 4)"]
  AssertGreen --> VerifyGreen{Gate: project-verify.js}
  
  VerifyGreen -->|Exit 1| DebugCode["Read evidence; fix or choose to reassess"]
  DebugCode -->|next check is justified| RunGreen
  DebugCode -->|assumption is contradicted or impact is unknown| ZoomOut["Agent-initiated approach-reassess"]
  ZoomOut --> ReadFacts["Review goal, acceptance, and evidence"]
  ReadFacts --> RunGreen
  
  VerifyGreen -->|Exit 0: Green| Refactor["Refactor: Optimize & audit Code-Doc Alignment (Law 6)"]
  
  Refactor --> RunVerify["Try: Run tests again"]
  RunVerify --> AssertRefactor["Assert: Present terminal logs as evidence (Law 4)"]
  AssertRefactor --> VerifyRefactor{Gate: project-verify.js}
  VerifyRefactor -->|Exit 1| Revert["Revert refactor / Fix"]
  Revert --> RunVerify
  
  VerifyRefactor -->|Exit 0| End([Feature verified & completed])
```

## Profile boundary

The profile describes the boundary crossed by the behavior under test. The
RED/GREEN/REFACTOR loop remains the same; only the evidence and fixtures
change.

```mermaid
flowchart TD
  Behavior[Behavior under test] --> Boundary{External process or service boundary?}
  Boundary -->|No| Unit[Unit profile]
  Boundary -->|Yes| Integration[Integration profile]
  Unit --> Loop[RED -> GREEN -> REFACTOR]
  Integration --> Loop
  Loop --> Evidence[Run tests and score evidence]
  Evidence -->|Gate fails| Loop
  Evidence -->|All gates pass| Done([Verified behavior])
```

## Recovery state

The former Rule-of-3 counter and forced-reflection path are retired under [#394](https://github.com/dyphn1/Harness-everything/issues/394). The agent may choose Zoom-out whenever evidence contradicts an assumption or reveals an unknown impact boundary, including on the first failure. When each attempt adds evidence or narrows the cause, the next justified TDD check may continue without a count or report requirement.

```mermaid
stateDiagram-v2
  [*] --> Red
  Red --> GreenAttempt
  GreenAttempt --> Green: tests pass
  GreenAttempt --> Retry: tests fail
  Retry --> GreenAttempt: next check justified by new evidence
  Retry --> ZoomOut: agent chooses reassessment
  ZoomOut --> Red: revised hypothesis
  Green --> Refactor
  Refactor --> [*]
```
