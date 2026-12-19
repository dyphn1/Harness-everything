---
name: harness-skills
description: Rules for editing canonical skills (skills/**).
globs:
  - "skills/**/SKILL.md"
---
- Every canonical SKILL.md stays at or under 500 tokens and keeps `## USE FOR:` and `## DO NOT USE FOR:`. Over budget: propose a sub-skill split before compressing wording.
- The description is a routing surface: differentiate neighbouring skills; `npm run test:collision` guards overlap.
- After adding, removing or renaming a skill run `npm run plugin:sync`, `npm run test:consistency` and `npm run test:plugin:openai`.
