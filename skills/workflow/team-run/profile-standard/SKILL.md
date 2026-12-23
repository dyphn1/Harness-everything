---
name: profile-standard
description: "Reference standard behavior profile (alias sonnet/sonnect) for non-trivial implementation, synthesis, and bounded judgment; runtime model choice is separate."
license: Apache-2.0
metadata:
  alias: fable-sonnet
  author: Miya Daniel
  version: 1.21.1
---

# Team Run — Standard Profile

> **Reference profile, not a standalone plugin skill.** Invoke this profile through `team-run` with `fable on sonnet`; plugin manifests do not register this nested directory independently.

## Skill Contract

| Component | Specification |
| :--- | :--- |
| **Trigger / Input** | Explicit `fable on sonnet` or the accepted typo `fable on sonnect`. |
| **Expected Output** | A bounded reasoning artifact, audit record, and verifier result. |
| **State Mutations** | Native host TODO tracker or Markdown checklist. |
| **Enforcement Gate** | Named pass condition, actual verification command, and visible unsupported-model handling. |

## USE FOR:
- Non-trivial implementation, analysis, document drafting, and research synthesis
- Bounded stages that need stronger reasoning than bulk processing

## DO NOT USE FOR:
- One obvious single-pass task
- Macro orchestration or final high-stakes decisions (select `fable on opus`)

## Run it

1. Resolve `sonnet` or `sonnect` to the `standard` behavior profile through `<this-skill-dir>/../scripts/model-selector.js`.
2. Spawn `worker-standard` when available; otherwise use the explicit inline/stop agent fallback. The runtime-model floor is advisory and never changes the profile.
3. Brief the exact artifact path, context, and pass condition; workers do not spawn workers.
4. Send high-stakes artifacts to `reviewer` and escalate contradictions instead of guessing.

Use `<this-skill-dir>/../references/model-matrix.md` for behavior-profile aliases, runtime floors, audit fields, and fallback policy.
