# Workflow: Skill Find

Skill ID `skill-find`

> Discover a third-party skill only after the reviewed local catalog and
> self-evolved manifest do not cover the requested capability.

## 1. Decision flow

```mermaid
flowchart TD
  Start([Capability request]) --> Local{Covered locally?}
  Local -->|Yes| UseLocal[Use the existing Harness skill]
  Local -->|No| Installed[Run npx skills list --json]
  Installed --> Search[Search skills.sh and npx skills find]
  Search --> Review[Read source SKILL.md and assess trust]
  Review --> Approval{Human approval?}
  Approval -->|No| Fallback[Handle directly or stop]
  Approval -->|Yes| Apply[Apply through use-skill.js or install explicitly]
```

## 2. Operating contract

1. Check `harness-everything`'s registry and `generated[]` entries first.
2. Query project and global installs live with `npx skills list --json`.
3. Search `skills.sh` and `npx skills find <query>` only when local coverage is
   absent; inspect the actual `SKILL.md`, source, and install signal.
4. Present the candidate and source. Do not fetch or apply it without explicit
   user approval.
5. Use `node "<this-skill-dir>/scripts/use-skill.js" <owner/repo[@skill]>` for
   the default six-hour OS-temp application. Use `npx skills add` only when the
   user explicitly wants a permanent install.

## 3. Verification

If search, network, or application fails, report the failure and continue with
the direct built-in solution. Never treat an unaudited third-party skill as a
first-party Harness skill or add it to the static manifest.

## Lazy-loading and trust boundary

The local catalog is the first source of truth. A candidate is inspected
before approval, and the detailed body is loaded only after the user agrees
to apply it.

```mermaid
sequenceDiagram
  participant Agent
  participant Catalog as Local catalog
  participant Search as skills.sh / npx
  participant User
  Agent->>Catalog: Check existing coverage
  alt Covered locally
    Catalog-->>Agent: Return the local skill
  else Missing locally
    Agent->>Search: Find candidates
    Search-->>Agent: Return source and metadata
    Agent->>User: Present candidate for approval
    User-->>Agent: Approve or decline
    Agent->>Agent: Load body only after approval
  end
```

## Failure handling

Search and application are optional edges. A failed edge returns control to a
direct solution without changing the static catalog.

```mermaid
flowchart TD
  Search[Search candidate] --> Inspect[Inspect source and trust signal]
  Inspect -->|Unsafe or unclear| Decline[Decline and use built-in path]
  Inspect -->|Acceptable| Approval{Human approval?}
  Approval -->|No| Decline
  Approval -->|Yes| Apply[Apply for the session]
  Apply -->|Failure| Decline
  Apply -->|Success| Verify[Verify the applied skill]
```
