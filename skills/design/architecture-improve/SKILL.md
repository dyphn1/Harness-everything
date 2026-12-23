---
name: architecture-improve
description: Discovers and transforms shallow or bloated modules into deep, SRP-compliant ones by splitting oversized objects/functions, extracting seams, and decoupling interfaces.
license: Apache-2.0
metadata:
  alias: improve-codebase-architecture
  author: Miya Daniel
  version: 1.21.5
---

# Improve Codebase Architecture (Deep & SRP Refactoring)

## 📋 Skill Contract

| Component | Specification |
| :--- | :--- |
| **Trigger / Input** | "refactor architecture", "split object/class", "apply SRP", tech debt |
| **Expected Output** | SRP proposal, Characterization Test safety net, TDD-guided extraction. |
| **State Mutations** | Extracts classes/functions/objects; adds characterization tests. |
| **Enforcement Gate** | Scan docs first; Characterization Tests before refactoring untested code. |

## Workflow

1. `[Discover]`: no blind refactoring — scan `CONTEXT.md`, `docs/adr/`, core interfaces first. Targets: SRP violations (>300 lines / >10 complexity), shallow modules, coupled seams.
2. `[Think]`: present the Deepening & SRP proposal (object splitting + seam abstraction) until approved.
3. `[Try]`: launch `tdd`; Characterization Tests first if legacy code lacks tests; extract incrementally, verifying tests after each change.
4. `[Summarize]`/`[Self-Evolve]`: if evidence changes the refactor diagnosis, optionally use `approach-reassess` at the first meaningful signal; productive iteration may continue when attempts add evidence or narrow the cause. Roll back only when checks show a regression, and record useful traps in `experience-review`.

Deep dive: <this-skill-dir>/references/README.md

## USE FOR:
- "refactor this architecture"
- "split this oversized class"
- "apply SRP here"
- "decouple these modules"

## DO NOT USE FOR:
- Features or bugfixes (use `tdd`)
- Style-only cleanups with no structure change
