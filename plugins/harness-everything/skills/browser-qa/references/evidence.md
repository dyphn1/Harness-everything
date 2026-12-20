# Browser QA evidence

Use the host’s available browser tooling against the runnable target and requested flow. Keep checks tied to the request: record the actions taken, the observed UI result, and relevant console errors. Include enough target and environment context to reproduce the observation without copying sensitive page data.

If no browser tooling is available, state which capability is missing, mark browser evidence `UNCHECKED`, and hand the result to `verification-loop`. Do not imply that a unit test or source inspection proves browser behavior.
