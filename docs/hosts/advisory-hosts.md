# Cursor, GitHub Copilot, Continue and Hermes

On these four hosts Harness is text and skills only. It has no hooks there: nothing stops a command, checks a turn or routes a request by itself. The agent follows the text, or does not.

## Install

Run this in your project, with the name of your host:

```
npx harness-everything install --cursor
```

`--copilot`, `--continue` and `--hermes` work the same way. Start a new session afterwards. Run `harness update` to check installed rules and skills. Use `--host cursor --local` to limit the check to this project. If a skill changed, review the paths before approving replacement. The previous tree stays in the printed backup folder. `harness verify-install` checks the result and `harness uninstall` removes it. Without `--no-skills`, all skills are copied; `--skill <name>` takes only that one and the core.

## Files in the project

| Host | Text for the agent | Skills | Record of the installation |
| --- | --- | --- | --- |
| Cursor | `.cursorrules` | `.cursor/skills/` | `.cursor/harness-everything/` |
| GitHub Copilot | `.github/copilot-instructions.md` | `.github/skills/` | `.github/harness-everything/` |
| Continue | `.continue/rules/harness.md` | `.continue/skills/` | `.continue/harness-everything/` |
| Hermes | `.hermes.md` | `.agents/skills/` | `.hermes/harness-everything/` |

The skill folders of the first three are links to `.agents/skills/`, or copies when a link is not possible. The installer adds its files to `.git/info/exclude`, so Git does not list them. If a text file exists already, your own content stays.

## What works

- The agent reads the rules and can load a skill.
- `harness next "<request>"` gives the route that a hook gives on other hosts. The text tells the agent to run it.
- `harness verify`, `harness board` and the other commands work as everywhere.

## Known limits

| Host | Limit |
| --- | --- |
| All four | No live session has been recorded. Tested is what Harness writes, not that the host reads it |
| Continue | The reviewed documentation describes rules, not skills. Whether Continue finds `.continue/skills/` is `Unknown` |
| Hermes | Loads project files only after you trust the project |

The evidence for each host is in [platform-capabilities.md](platform-capabilities.md).
