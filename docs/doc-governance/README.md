# Document Governance

A small change in wording can change what an agent does. Every edit to an explanatory document must therefore be needed and stay within its scope. Agents maintain the documents; the owner reads what changed and why.

Work moves from **design**, to **project documents**, to **implementation**, so that an agent sees the reason before it builds.

## Working rules

- Prefer a diagram with a short list to plain prose.
- Delete an outdated document. Git keeps it. Archive only when the old and the new text must both stay meaningful.
- Put a new document in its topic folder, never at the `docs/` root.
- Link each document from the page of its topic. CI checks this (`npm run test:docs:reachable`). Only `README.md` may lie in `docs/` itself. A link to a folder covers the files directly in it, so a new file there passes without a page edit.
- Each topic has a `README.md` for today and a `history.md` for what was tried.

## Documents

| Document | Read it for |
| --- | --- |
| [document-lifecycle.md](document-lifecycle.md) | Tiers, placement, identifiers, statuses and checks |
| [governed-index.md](governed-index.md), [adr/](../adr/) | Governed documents and decision records |
| [doc-evidence-boundary.md](doc-evidence-boundary.md), [doc-evidence-baseline-binding.md](doc-evidence-baseline-binding.md) | How document evidence is read and bound to a version |
| [doc-provider-suggestions.md](doc-provider-suggestions.md) | Contract of the advisory provider suggestions |

A change to the policy files or to the list of governed documents needs a review by the owner. The owner's account applies the `U5` label and posts an approval that names the exact candidate commit and the exact base commit; a change to either one voids it.

## Known limits

- **Accepted:** The strict review tier still covers files that explain nothing, such as test runners.
- **Moved to V2:** A change in code does not point to the document that describes it.
What was tried before is in [history.md](history.md).

## Open work

| Issue | Subject |
| --- | --- |
| [#381](https://github.com/dyphn1/Harness-everything/issues/381) | ci(governance): close the authority-boundary enforcement gap after #376 |
| [#350](https://github.com/dyphn1/Harness-everything/issues/350) | docs(doc-lifecycle): Docuvia pilot limitations — code→doc dependency edge and 3a derivation hygiene |
| [#325](https://github.com/dyphn1/Harness-everything/issues/325) | feat(docs): documentation family, PRD/ADR governance and doc-change workflow |
