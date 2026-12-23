# Slice Detail

Lazy-loaded detail for `plan-implement`. Read it when a plan has more than one slice or when a slice is blocked.

## Choosing slices

- A slice is the smallest change that runs end to end and can be verified by itself.
- Order slices by dependency: a slice starts only when every slice it depends on has passed its verification.
- If two slices can be verified independently, keep them separate; if one cannot run without the other, merge them.

## Recording each slice

For every slice, record in the working notes (not in the approved plan):

| Field | Content |
| :--- | :--- |
| Slice | One line naming the behavior it adds or the path it connects |
| Depends on | Earlier slice ids, or `none` |
| Verification | The command or check that proves the slice, with its result |
| Status | `pending`, `verified` or `blocked: <reason>` |

## When a slice is blocked

1. Name the failing check and its output. Do not advance.
2. If the cause is a behavior defect, fix it inside the slice with `tdd`.
3. If the same blocker survives two attempts, or the plan turns out to be wrong, stop and hand the evidence to `approach-reassess`.
4. Never mark a blocked slice `verified` to keep the sequence moving.

## Leaving the plan

- Do not extend the approved scope from inside a slice. Record the new work as a follow-up item for the owner.
- The plan is complete only when every slice is `verified` and the final end-to-end check has run.
