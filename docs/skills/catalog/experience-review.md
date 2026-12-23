# Workflow: Self-Evolve

> The host agent supplies relevant session evidence and a generalized root-cause analysis. `experience-review` classifies, validates, and persists the lesson; it does not collect host transcripts.

Load `experience-review/references/memory-resolution.md` on demand when the persistence decision, fallback path, lazy-loading rule, or dynamic-skill registration details are needed.

## 1. Responsibility boundary

The host agent may inspect the current session and any history explicitly exposed by the host. It selects the evidence and states the reusable root cause. `experience-review` MUST NOT scan global host transcript stores or persist raw transcripts.

## 2. Persistence flow

```mermaid
graph TD
  Start([Agent has resolved a recurring problem]) --> Evidence["Agent selects allowed evidence and states root cause"]
  Evidence --> Memory{Existing workspace memory?}
  Memory -->|Yes| Lines{Target under 60 lines?}
  Memory -->|No| Route["Choose workspace memory fallback"]
  Lines -->|Yes| Append["Append concise rule"]
  Lines -->|No| Modular["Create topic memory and add lazy-load pointer"]
  Route --> Append
  Append --> Validate["Run experience-review self-regression and quality gates"]
  Modular --> Validate
  Evidence -->|Reusable multi-step pattern| Dynamic["Load skill-write, create draft skill, register generated[]"]
  Dynamic --> Validate
  Validate --> Done([Lesson persisted])
```

## 3. Triggering and routing

The agent invokes `experience-review/SKILL.md` after a resolved struggle, approach-reassess recovery, or explicit request. It passes the selected evidence and root cause to `persist-memory.js`, or routes a reusable pattern through `skill-write` and `register-dynamic-skill.js`. The router later matches registered `generated[]` metadata; this is not an automatic transcript scan.

## 4. Example

After resolving a recurring Windows path error, the agent summarizes the cause, checks existing memory, and chooses either a concise rule or a draft dynamic skill. It runs the relevant quality/self-regression gate before persistence and records only the generalized lesson.

## 5. Verification checklist

- [ ] Evidence came from the host context the agent is authorized to inspect.
- [ ] No raw transcript, secret, or one-off detail was persisted.
- [ ] Rule/dynamic-skill classification and deduplication passed.
- [ ] Self-regression passed before the memory or manifest changed.

## Persistence boundary

The host supplies selected evidence. `experience-review` receives only that brief,
then chooses a small rule or a reusable skill. It never scans transcript
stores on its own.

```mermaid
flowchart LR
  Host[Host evidence and root cause] --> Classify{Reusable procedure?}
  Classify -->|No| Rule[Persist a concise rule]
  Classify -->|Yes| Draft[Load skill-write and draft a skill]
  Rule --> Gate[Deduplicate and quality-check]
  Draft --> Gate
  Gate -->|Pass| Record[Write the selected memory or manifest]
  Gate -->|Fail| Stop[Leave state unchanged]
```

## Persistence outcomes

The decision is made from the lesson, not from transcript discovery. A long
existing memory is split into a topic file and reached through a pointer.

```mermaid
flowchart TD
  Lesson[Resolved lesson] --> Existing{Matching workspace memory?}
  Existing -->|Short enough| Append[Append the defensive rule]
  Existing -->|Too long| Split[Create topic memory and pointer]
  Existing -->|No| Fallback[Choose the workspace fallback]
  Fallback --> Append
  Append --> Verify[Run the relevant gate]
  Split --> Verify
```
