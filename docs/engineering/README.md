# Engineering

Harness must run where its users work, and Windows is the main platform of the intended users. Support for every system and security come first. Time is saved by choosing the tests that match a change, never by reducing what is covered.

Any change in what an agent receives should be released, whatever the commit is called.

## How it works today

```mermaid
flowchart LR
  C["Change"] --> L["Local gates"] --> P["Pull request"]
  P --> CI["CI on Ubuntu, Windows and macOS<br/>plus a Node 22 floor"] --> M["Merge"] --> R["Automatic release, if the<br/>commits need a new version"]
```

| Document | Read it for |
| --- | --- |
| [repository-contract.md](repository-contract.md) | Generated summary of runtimes, workflows and gates |
| [CONTRIBUTING.md](../../CONTRIBUTING.md) | Setup and what a pull request needs |
| [RELEASING.md](../../RELEASING.md), [release-evidence.md](release-evidence.md) | How a release happens, and what was observed |
| [naming-table.md](../skills/naming-table.md#8-tests) | How test files are named |

Tests are named after the topic, the part they protect and the purpose, for example `hooks-verification-remind-behavior`.

## Known limits

- **Fix in V1:** A `docs` commit without a breaking change does not trigger a release by itself, even when it changes skill text. A planned check will reject commit types that trigger no release, such as `docs` or `chore`, when a commit changes how a skill or a hook behaves.
- **Moved to V2:** The test groups stay as they are. They are visible in the names, but CI does not yet choose groups by change.
- **Accepted:** Tests that compete for resources can fail without a real defect; they are watched, not hidden.

What was tried before is in [history.md](history.md).

## Open work

| Issue | Subject |
| --- | --- |
| [#392](https://github.com/dyphn1/Harness-everything/issues/392) | Test environment: watch list for resource-contention flakes (observe only) |
| [#349](https://github.com/dyphn1/Harness-everything/issues/349) | CI/test reliability and duration: long-term improvement (Windows first) |
