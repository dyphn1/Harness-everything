# Workflow: Skill Style Apply

> Applies the Harness writing standard to SKILL.md files — covering new skills, structure reviews, naming and frontmatter conventions, tone, formatting, and progressive disclosure across the catalog.

Source of truth: `skill-style-apply/SKILL.md`.

---

## 1. Skill Behavior Workflow

```mermaid
graph TD
  TriggerEdit["Trigger: creating, reviewing, or refactoring a Harness SKILL.md"] --> FrontAccurate["Keep frontmatter accurate and description routeable"]
  FrontAccurate --> SectionCheck["Cover purpose, Skill Contract, usage/applicability, and actionable rules; order may vary"]
  SectionCheck --> ImperativeGate["Use imperative language and name the enforcing command or gate"]
  ImperativeGate --> OverlapCheck["Avoid overlap with OS-layer routing or domain expertise"]
  OverlapCheck --> ConsistencyGate["Gate: npm run test:consistency plus style-guide review"]
  ConsistencyGate --> ConciseOut["Output: concise, complete, non-overlapping SKILL.md"]
```

```mermaid
graph TD
  StyleGuide["Deep dive: skill-style-apply/references/style-guide.md"] --> ToneFormat["Standardize tone, formatting, and progressive disclosure"]
  ToneFormat --> NoMutate["State mutations: none; writing and review standard only"]
  NoMutate --> OverlapAvoid["No overlap with existing catalog entries"]
```

## 2. Triggering and Routing Path

```mermaid
graph LR
  NewSkillReq["Creating a new SKILL.md file"] --> StyleSkill["skill-style-apply / SKILL.md"]
  RefactorReq["Refactoring or reviewing an existing SKILL.md"] --> StyleSkill
  ToneReq["Deciding tone, structure, or enforcement style"] --> StyleSkill
  OverlapReq["Checking overlap with an existing skill"] --> StyleSkill
```

```mermaid
graph LR
  StyleSkill2["skill-style-apply / SKILL.md"] -->|For intent interviews, drafting, prompt tests| CreatorSkill["skill-write / SKILL.md"]
  DynRoute["Routing rules for dynamically generated mid-session skills"] -->|Owned by| SelfEvolve["experience-review"]
  NonHarness["Non-Harness skill formats outside harness-everything"] -->|Out of scope| NotStyle["Not skill-style-apply"]
```

## 3. Real-World Use Case

An author drafts a new `backup-restore` SKILL.md and runs a style pass. They tighten the frontmatter description for routing, check that the skill purpose, Skill Contract, usage/applicability, and actionable rules are all present without forcing a global section order, rewrite vague advice in imperative language naming `npm run test:consistency` as the gate, remove duplicated routing already owned elsewhere, and check `skill-style-apply/references/style-guide.md`. Intent interviewing and prompt testing are handed to `skill-write/SKILL.md` per the Core Rules.

## 4. Verification Check

- [ ] Frontmatter accurate and description routeable
- [ ] File covers the skill purpose, Skill Contract, usage/applicability, and actionable rules; section order may vary
- [ ] Imperative language used with the enforcing command or gate named (`npm run test:consistency` plus style-guide review)
- [ ] No overlap with OS-layer routing or domain expertise; catalog overlap checked
- [ ] Tone, formatting, and progressive disclosure standardized per `skill-style-apply/references/style-guide.md`
- [ ] State mutations are none — treated as a writing and review standard only
- [ ] Intent interviews, drafting, and prompt tests routed to `skill-write/SKILL.md`, not handled here
- [ ] Routing rules for dynamically generated mid-session skills left to `experience-review`
- [ ] Not applied to non-Harness skill formats outside `harness-everything`
