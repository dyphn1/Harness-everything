# Self-Evolve — Memory Resolution & Execution Details

Details moved from SKILL.md. Read when you need the full decision matrix or the reasoning behind the cleanliness rules.

## Responsibility Boundary

Harness may observe only its own structured runtime events. Agent-initiated reassessment is not triggered by a retry counter; supported structured events such as verifier fail→pass may create privacy-minimal lesson candidates automatically. Raw prompts, commands, tool output, source text, and global host transcripts are not copied into those candidates. The agent or Human Partner still supplies the generalized rule before evaluation. `experience-review` MUST NOT scan global transcript stores, persist raw transcripts, or act as a transcript daemon.

## Triggers

- **After Reassessment**: When an agent-chosen `approach-reassess` yields a reusable insight.
- **Major Breakthrough**: Upon completing complex tasks that revealed non-obvious framework limits or architectural edge cases.
- **Explicit Request**: When the user asks to "remember this lesson" or "save this to memory".

## Execution Process & Memory Resolution Flow

```mermaid
flowchart TD
    Runtime[Harness-owned recovery evidence] --> Opportunity[Learning opportunity]
    Opportunity --> Candidate[Lesson candidate: proposed]
    Candidate --> Screen[Generalized rule + safety/quality screening]
    Screen --> Eval{Evidence class}
    Eval -->|objective verifier fail→pass| Accepted[accepted for governed promotion]
    Eval -->|linear recovery / insufficient replay| Hold[inconclusive]
    Eval -->|unsafe/weak| Reject[rejected]
    Accepted --> Auth[Exact words of the user]
    Auth --> Durable[RULES.md + memory-index.json]
    Durable --> Retrieve[Scoped deterministic retrieval]
    Retrieve --> Outcome[retrieved → validated / regressed / superseded]
```

The versioned candidate contract is `<this-skill-dir>/schemas/experience-candidate.schema.json`. Runtime creation records only structured IDs/hashes/status transitions. Candidate states are distinct from effectiveness claims: `accepted` means the evidence is grounded enough to permit governed memory promotion, while `evaluation.improvementClaim` remains false until #71/later recurrence evidence supports a behavioral claim.

For a simple rule, inspect/list the session candidate, evaluate it with a generalized constraint or tip, and promote only an `accepted` candidate. The quoted request is used up by one write; the session in which the user said it may differ from the original recovery session and both provenances remain recorded. Do not replace the quotation with a free-form `--role` or `--session-id` claim. Active team runs remain candidate-only; durable promotion happens through a later authorized coordinator/experience-review path.

For a reusable multi-step procedure, load `skill-write/SKILL.md`, create the draft skill, and use `register-dynamic-skill.js` to update each platform's `manifest.json` `generated[]` registry. The host agent remains responsible for deciding which evidence is relevant; these scripts do not discover session history.

## Workspace helper and diagnostics

| Contract | Behavior |
| --- | --- |
| Trusted imports | Select one layout using its installation marker: source `package.json` takes precedence; packaged `skills/` requires `.codex-plugin/plugin.json`. Load only that root’s `scripts/lib/workspace.js`; never fall through to ancestor/project/cwd code. |
| Identity and state | Use the canonical resolver and `HARNESS_STATE_HOME` precedence; source and plugin read the same workspace/session candidates. No alternate state root. |
| Missing helper | `WORKSPACE_HELPER_UNAVAILABLE` identifies the selected helper path or invalid layout marker and cause; absent or broken helpers fail without trying another layout. |
| Unresolved identity | `WORKSPACE_ROOT_UNRESOLVED` exits nonzero; do not substitute cwd when canonical resolution fails. |
| Unusable state | `WORKSPACE_STATE_UNAVAILABLE` exits nonzero for invalid state paths or failed reads; only a genuinely absent candidate directory returns `[]`. |
| Writes | Existing screening and workflow authorization still apply. Resolver failures never authorize persistence or state repair. |

## Candidate Lifecycle

```text
observed -> proposed -> screened -> evaluated
                              -> accepted -> persisted -> retrieved
                              |                         -> validated
                              |                         -> regressed
                              |                         -> superseded
                              -> rejected
                              -> inconclusive
```

- Legacy `rule-of-3-recovery` candidates are historical, remain `inconclusive`, and do not act as an active trigger.
- `verifier-fail-pass` can pass deterministic grounding checks because the retained contract records an objective fail→pass transition, but this still does not prove future behavioral improvement.
- Identical runtime evidence is idempotent and maps to one candidate ID.
- Runtime hooks can create candidates but cannot call the durable memory writer directly.
- Record later evidence explicitly with `experience-candidate.js observe --outcome retrieved|validated|regressed|superseded --evidence "<ref>"`; outcome transitions never happen merely because a rule exists.

## Memory Governance Rules

1. **The user's words first** (#771): `--authorization "<exact words>"` holds the request of the user, quoted as the whole message, one whole sentence, or a part between two of the marks `. , ; : ! ?`, their full-width forms, `、` and line ends, with at most 500 characters. A sentence can be missed when a space is missing behind a mark; then quote the whole message. The writer checks that the user said it in this workspace, and stores it with the rule. One message gives one write. The program does not know what a sentence means: you decide whether it is a request. Do not write when the user took it back later, do not quote a sentence that only mentions remembering, and ask when it is unclear. A plan says `memory.write=none` when the router noticed no request, or when the user forbade memory; a quoted request counts all the same, so do not quote one that came before such a prohibition. In a team run with open stages, and in a plan that may only propose, the result is a proposal. The check protects against mistakes, not against an agent that starts a session of its own and says the words there.
2. **No direct-append fallback**: file/shell edits to `RULES.md` bypass authorization, screening, retention, and metadata. If `persist-memory.js` cannot find the quoted request, stop instead of silently writing memory another way.
3. **Machine-readable metadata is authoritative for retrieval**: durable writes update `memories/repo/memory-index.json` with source, SHA-256, writer workflow/session, status, retention, and task/requirement/role scope. `RULES.md` remains the human-readable record.
4. **Retention is non-destructive**: stale, expired, and superseded records remain on disk for audit but are excluded from default retrieval.
5. **Scoped retrieval is fail-closed**: call `agent-workspace-scaffold/scripts/index_memory.js --retrieve --workspace <root> --task "<task>" [--requirement "<requirement>"] [--role "<role>"]`. No retrieval context returns no memory. Every included record is marked `untrusted-data` and cannot override higher-authority instructions or workflow contracts.
6. **Similarity is conservative**: likely duplicates or possible paraphrases become review candidates instead of silently deleting or duplicating durable memory. Two rules must not contradict each other: after a write, the writer lists the active rules on the same subject. When one conflicts, ask the user which one holds and retire the other.
7. **`self-regression.js` is not a persistence authorization gate**: it remains relevant only when changing this repository's own scripts/skills or registering a dynamic skill. Ordinary memory authorization comes from the quoted request plus `persist-memory.js` screening.

## Durable disposition

Observation records evidence; it does not change durable-memory eligibility. Candidate outcomes (`validated`, `regressed`, `superseded`) and assessment results (`positive`, `neutral`, `negative`, `inconclusive`, `not-applicable`) are distinct from index status (`active`, `stale`, `superseded`). Behavioral, lesson, mechanism and unresolved attribution are also separate:

| Attribution | Use when evidence establishes | Improvement target |
|---|---|---|
| Behavioral | The agent received an applicable lesson but did not recognize or apply it correctly, or its recovery behavior deteriorated. | Agent or Harness behavior |
| Lesson | The lesson was correctly delivered and applied, yet evidence shows it is incorrect, incomplete, ineffective, or causes adverse effects. | The lesson |
| Mechanism | Expected retrieval, delivery, or enforcement failed. | The responsible mechanism |
| Unresolved | Evidence is missing, conflicting, or insufficient for attribution. | Retain the evidence gap; make no forced conclusion |

An observation never supplies a durable disposition by itself. A negative result is not automatically a lesson defect; establish applicability, exposure, application and outcome before attribution. Recovery, stable equilibrium, unknown exposure and inconclusive evidence do not imply retirement.

An explicit disposition uses `persist-memory.js` with the quoted request of the user. Words that the user did not say, a request that was used, `memory.write=propose`, or an active team worker downgraded to `propose` cannot change the index. Approved retirement maps `active → stale`; approved replacement maps `active → superseded`. No new status is introduced. Reactivation is unavailable here: `observe validated` and a disposition request for `active` do not restore eligibility. A future reactivation needs its own governed operation and must preserve `validUntil`.

The writer matches one record by ID, full `contentSha256`, expected status, and any supplied source under a shared index-writer lock. Missing, duplicate, or mismatched records fail closed. A successful change appends `{fromStatus, toStatus, reasonCode, reason, evidenceRef, writer, appliedAt}` to optional `statusHistory` on that same record and publishes the updated index atomically; `schemaVersion` remains 1. Content, source, writer provenance, scope, and expiry are retained. Retrieval continues to exclude every non-active record using the existing filter.

Append and disposition share the same lock and re-read the index while holding it. A busy lock returns `index-locked` without writing or consuming authorization. Pre-commit refusals leave the request unused. Consumption records `publishing`, never an applied outcome. After authorization is consumed, publication failure returns nonzero and records `failed`; the user has to ask again. The index rename is the commit point: only after it succeeds is the authorization outcome updated to `persisted` or the disposition result. A crash between consumption and that rename leaves `publishing`, not a false success. A later reporting or lock-cleanup error after the rename must not be described as an unapplied index change. For append, a `RULES.md` write that precedes a failed index publish is rolled back; if rollback also fails, both failures are surfaced and no success is reported. `RULES.md` and the index are separate files and are not jointly atomic. No recovery store, counters, thresholds, or automatic retirement are added.


## Purpose

Through `experience-review`, we transform "invalid trial-and-error", which might otherwise waste Tokens, into a valuable "moat" for the system. Even if the underlying model doesn't become inherently smarter, equipped with these memories, the system will automatically avoid known traps and break through its original reasoning ceiling.
