---
name: browser-qa
description: "Run browser-based quality checks on a working web page or app, and record observed UI behavior and relevant console errors. USE FOR: \"QA this page in a browser and check the console\", \"smoke-test the sign-in flow in a browser\". DO NOT USE FOR: \"build a responsive settings page\", \"run the parser unit tests\" (tdd)."
license: Apache-2.0
metadata:
  author: Miya Daniel
  version: 1.13.1
---

# Browser QA

## USE FOR:
- Checking a runnable page or app through browser UI behavior.
- Recording relevant console errors during a requested flow.

## DO NOT USE FOR:
- Building or changing the web interface (implementation work).
- Running unit or integration tests without a browser request (`tdd`, `verification-loop`).

Take the runnable target and requested user flow from implementation or verification. Use the host’s available browser tooling to record actions, observed outcomes, and relevant console errors. When tooling is unavailable, report that capability gap and mark browser evidence `UNCHECKED`. Hand the result to `verification-loop`.

Deep dive: <this-skill-dir>/references/evidence.md
