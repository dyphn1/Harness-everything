# Browser QA

Source of truth: `browser-qa/SKILL.md`. The skill lives at `skills/verification/browser-qa/`.

The router may offer `browser-qa` as an optional candidate when a user asks to check a runnable page or app in a browser. A candidate does not force the skill to load or change the surrounding workflow obligations.

```mermaid
flowchart LR
  Request[Runnable target and requested flow] --> Available{Browser tooling available?}
  Available -->|yes| Observe[Record actions, UI outcomes, and relevant console errors]
  Available -->|no| Gap[Report missing capability and mark browser evidence UNCHECKED]
  Observe --> Verify[Hand result to verification-loop]
  Gap --> Verify
```

## Handoff

- Take the runnable target and requested user flow from implementation or verification.
- Use the host’s available browser tooling to record actions, observed outcomes, and relevant console errors.
- When tooling is unavailable, report the capability gap and mark browser evidence unchecked.
- Hand the result to `verification-loop`.

## Scope

- Browser QA checks user-visible behavior for the requested flow.
- UI implementation stays with the implementation step; parser and service tests stay with `tdd` and `verification-loop`.
- Browser capability remains optional and does not alter workflow topology or permission behavior.
