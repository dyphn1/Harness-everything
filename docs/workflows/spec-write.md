# Workflow: To Spec

> Synthesizes an already-discussed conversation into whichever written artifact actually fits — feature spec, CLI/API reference, schema doc, or dev doc — and publishes it per this repo's own `projectDocs` entry inside `harness-everything/manifest.json`. Advisory in both Tier 2 and Tier 3 toward other skills; its own Step 0 framework check is a mechanized script gate, not advisory.

---

## 1. Skill Behavior Workflow

This section visualizes how the `spec-write` skill executes internally, detailing the sequence of operations, state transitions, and evaluation steps.

```mermaid
graph TD
  Start(["/spec-write invoked"]) --> OutlinePreview["Phase 1: Present 10-20 Line Outline Preview & Path to User"]
  OutlinePreview --> UserApproved{"User Approves Outline?"}
  UserApproved -->|No / Adjustments Needed| AdjustOutline["Refine Template Shape & Outline"] --> OutlinePreview
  
  UserApproved -->|Yes| CheckScript["Phase 2: node spec-write/scripts/check-project-docs.js check"]
  CheckScript --> ExitCode{"Exit code?"}
  ExitCode -->|0: projectDocs complete or inferred| ResolveConfig["Use Configured / Inferred docLocation"]
  ExitCode -->|1 / Script Missing| InspectWorkspace{"Inspect Workspace Folders"}
  
  InspectWorkspace -->|Folder Found| ResolveWorkspace["Use docs/specs/, docs/reference/, docs/adr/, .scratch/"]
  InspectWorkspace -->|No Folder| ResolvePlatform["Fallback to .github/harness-everything/specs/"]
  
  ResolveConfig --> WriteDoc["Generate & Publish Full Document"]
  ResolveWorkspace --> WriteDoc
  ResolvePlatform --> WriteDoc
  
  WriteDoc --> End(["Spec Document Published Successfully"])
```

---

## 2. Triggering and Routing Path

This diagram illustrates how `spec-write` is reached through user requests and how it chains with companion skills in the Harness OS ecosystem.

```mermaid
graph LR
  Router["harness-everything / tier-classify.js"] -->|Keyword: spec / PRD / cli reference / schema doc / dev doc| Suggest["Suggests spec-write/SKILL.md - advisory only, still explicit-invoke"]
  Suggest --> TS["spec-write / SKILL.md"]
  TS -->|Step 0, mandatory| Gate["check-project-docs.js check - scans repo-local manifest.json homes only"]
  Gate -->|Exit 1, first run only| Init["check-project-docs.js init writes projectDocs into manifest.json"]
  Init --> TS
  Manifest["harness-everything/manifest.json (also owned by scripts/lib/manifest.js + experience-review's generated registry)"] -.->|same file, different key| Gate
  GWD["plan-docs-challenge / SKILL.md"] -->|Settles decisions BEFORE, feeds feature-spec shape| TS
  GM["plan-challenge / SKILL.md"] -->|Settles decisions BEFORE| TS
  TDD["tdd / SKILL.md (Tier 2)"] -.->|Optional pre-implementation doc, never blocks Red/Green/Refactor| TS
  TS -->|Unresolved fork found mid-synthesis| GWD
  TS -->|Published doc becomes input for| ToTickets["ticket-split / SKILL.md (planned)"]
```

---

## 3. Real-World Use Case Flowchart

```mermaid
graph TD
  Start["Tier 2 task: add a new `harness todo export` CLI command"] --> Invoke["/spec-write invoked (optional, offered by router)"]
  Invoke --> RunCheck["node check-project-docs.js check"]
  RunCheck --> Exit0["Exit 0 - .claude/harness-everything/manifest.json already has projectDocs from a prior run"]
  Exit0 --> Gather2["Gathers context: existing native or Markdown checklist conventions"]
  Gather2 --> PickShape2["Picks cli-reference.md - not feature-spec, no user stories needed"]
  PickShape2 --> ConfirmFlags["Confirms --format and --since flag names with user"]
  ConfirmFlags --> Draft["Writes doc from templates/cli-reference.md, adapted headings"]
  Draft --> ReadDocLoc["projectDocs.docLocation says docs/reference/"]
  ReadDocLoc --> PublishLocal["docs/reference/todo-export.md - not filed as an issue"]
  PublishLocal --> Done(["Doc published; TDD proceeds unblocked either way"])
```

---

## 4. Verification Check

To ensure `spec-write` is operating in strict compliance with Harness OS design laws, verify the following:

- [ ] **Mechanized Gate, Not Prose**: Step 0 ran `check-project-docs.js check` and honored its exit code — it did not skip straight to inferring the framework from prose memory of past runs.
- [ ] **Repo-Local, Not Global**: `projectDocs` was read from / written to a workspace-relative platform home only (`.claude/`, `.cursor/`, `.github/`, `.codex/`, `.continue/` under this repo) — never `~/.agents` or the global `~/.claude` manifest, which would leak this repo's tracker into unrelated projects.
- [ ] **Pointer, Not Payload**: Every `projectDocs` field is a short pointer (≤ 200 chars, enforced by `init`) — elaborate content (a full issue template, a per-context doc map) lives in its own file, referenced by path, not inlined into `manifest.json`.
- [ ] **No Re-Interview Violation**: Beyond the one-time Step 0 setup, the skill did not ask the user questions that a prior `plan-challenge`/`plan-docs-challenge` pass, or the conversation itself, already answered.
- [ ] **Adaptive Shape Selection**: The template picked (feature-spec / cli-reference / schema-doc / dev-doc) actually matches the artifact being documented — not defaulted to the heaviest shape out of habit.
- [ ] **Shape-Correct Destination**: A feature-spec was filed as an issue; a CLI-reference/schema-doc/dev-doc was written under `docLocation` instead, unless the user explicitly confirmed it should also be an issue.
- [ ] **Non-Blocking Toward Other Skills**: The Step 3 confirmation happened before publishing, and spec-write's own execution never delayed or gated `tdd`/`change-verify` in a Tier 2 flow.
