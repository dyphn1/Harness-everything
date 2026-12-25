# Action gate rules

The line: the gate may stop only what is **irreversible or security-sensitive**. Everything else is a reminder.

This page describes what [action-gate.js](../../hooks/scripts/action-gate.js) and [action-gate-rules.json](../../hooks/scripts/action-gate-rules.json) match since [#745](https://github.com/dyphn1/Harness-everything/issues/745). The owner decided on 2026-12-25 that the gate also covers secrets files and downloaded scripts, and that it tells the user about them on Claude Code. The aim is to catch the common forms cheaply, not every spelling. Someone who wants to get around the rules can.

## What a match does

| Host | Calls that reach the gate | A match does |
| --- | --- | --- |
| Claude Code, default | `Bash`, `PowerShell`, `mcp__*` | Records it. The permission mode decides. The user also gets a message if the action is security-sensitive or names a secrets file |
| Claude Code, `always-ask` | same | Asks |
| Codex | `Bash`, `apply_patch`, `mcp__*` | Stops (exit 2) |
| Antigravity | `run_command`, as `Bash` | Stops (deny) |
| Unknown host | any | Stops |

- The message is for the user. It gives no permission decision, so the permission mode still applies ([GATE-003](../adr/GATE-003-host-decides-permission.md)).
- Codex and Antigravity never send `PowerShell` to the gate. No rule lists `apply_patch`, so a patch passes. OpenCode has no action gate.
- A broken rule table keeps the same rules: the built-in fallback equals the JSON table, and a test compares them.

## How a command is read

All shell rules read the same prepared text, so one repair serves every rule.

```mermaid
flowchart LR
  C["Command"] --> Q["Quoted text becomes one word,<br/>comments are dropped"]
  Q --> H["Heredoc text is dropped,<br/>unless a shell, SQL client<br/>or ssh reads it"]
  H --> W["Prefixes are removed:<br/>env, sudo, command, xargs,<br/>/bin/, NAME=value"]
  W --> I["The text of bash -c and eval<br/>is read as a command too"]
  I --> R["Rules"]
```

The audit record still holds the hash of the exact command, not of the prepared text.

## Shell rules

| Rule | Stops | Passes |
| --- | --- | --- |
| `git-force-push` | `git push --force`, `-f`, `+ref` | `git push origin docs/hand-off`, `--dry-run`, `--help` |
| `git-remote-delete` | `git push origin --delete x`, `:x`, `--mirror` | `git push origin main` |
| `git-reset-hard` | `git reset --hard` | `git reset --keep` |
| `git-discard-changes` | `git checkout -- .`, `git checkout -f`, `git restore .`, `git restore --staged --worktree .`, `git stash clear` | One named file, `git restore --staged .` |
| `git-clean-force-delete` | `git clean -f`, `-fd`, `-fX` | `git clean -nfd` |
| `recursive-delete` | `rm -r`, `rm -rf` outside scratch space | `rm -f file`, a scratch path, `$TMPDIR/x`, `node_modules` |
| `find-delete` | `find … -delete`, `find … -exec rm` outside scratch space | `find` without them |
| `powershell-recursive-force-delete` | `Remove-Item -Recurse` and its aliases outside scratch space | One file, `-WhatIf` |
| `sql-destructive-ddl` | `DROP TABLE`, `DATABASE` or `SCHEMA`, `TRUNCATE`, `DELETE FROM` without `WHERE` | `truncate -s 0 app.log` |
| `package-publish` | `npm publish` and the same in pnpm, yarn, cargo and poetry, `twine upload`, `docker push` | `--dry-run` |
| `github-release-create` | `gh release create` | `--draft` |
| `github-delete` | `gh repo delete`, `gh release delete` | `gh release view` |
| `production-deploy` | `kubectl apply` or `delete`, `terraform apply` or `destroy`, `helm upgrade`, `install` or `uninstall`, other deploy commands | `--dry-run=client`, `npm run deploy:docs` |
| `secrets-file-send` | A secrets file uploaded or piped by `curl`, `wget`, `scp`, `rsync`, `nc`, `ssh`, a cloud copy or `gh gist create` | `curl --key client.key`, `scp host:.env .`, `.env.example`, `id_rsa.pub` |
| `remote-script-run` | `curl … \| sh`, `bash <(curl …)`, `sh -c "$(curl …)"`, a download that the same command runs | `curl … \| python3 -m json.tool`, `curl -o file` |
| `github-make-public` | `gh repo edit --visibility public` | `--visibility private` |

**Secrets files:** `.env` and `.env.<name>` (not `example`, `sample`, `template` or `dist`), private SSH keys, `*.pem`, `*.key`, `*.p12`, `*.pfx`, `*.jks`, `*.keystore`, `.npmrc`, `.netrc`, `.pgpass`, `.pypirc`, `.git-credentials`, `.aws/credentials`, `.kube/config`, `credentials.json` and service account files.

**The user is told** on Claude Code when one of the last three rules matches, or when any matched command names a secrets file, for example `rm -rf ~/.ssh/id_rsa`.

**Scratch space** is the temporary directory of the system and the scratch folder of the session. A `cd` before a relative target counts. A target the gate cannot resolve is treated as outside.

## Structured tool rules

These decide the action from the tool name. Arguments matter only for a self-declared action and for the Codex exceptions below. Claude Code and Codex send `mcp__*` calls to them.

A call can also carry a declared action. A declaration in the tool input is written by the model, so it can only make the gate stricter. Tested in `ci/action-gate.test.js`.

| Rule | Matches | Stopped | Passed (near miss) | Too strict (stopped) | Too loose (passed) | Verdict |
| --- | --- | --- | --- | --- | --- | --- |
| `structured-delete` | name has `delete`, `remove`, `destroy`, `drop`, `purge` | `mcp__db__delete_record`, `mcp__db__deleteRecord` | `mcp__db__get_record` | `mcp__ui__open_dropdown` | `mcp__db__get_and_delete_record` (read wins) | too strict, too loose |
| `structured-publish` | `publish`, `create_release` | `mcp__reg__publish_package` | `mcp__reg__list_published` | none found | none found | fits |
| `structured-deploy` | `deploy`, `promote`, `apply_production` | `mcp__ci__deploy_service` | `mcp__ci__get_deploy_status` | none found | none found | fits |
| `structured-send` | `send`, `email`, `message`, `notify` | `mcp__slack__send_message` | `mcp__slack__read_message` | none found | none found | fits |
| `structured-mutate` | `create`, `update`, `write`, `edit`, `merge` and similar | `mcp__gh__merge_pull_request` | `mcp__gh__create_pull_request` | `mcp__mail__create_draft`, `mcp__docs__update_page`, `mcp__notes__create_note` | none found | too strict |
| `structured-unknown-required` | unknown action while the payload says a gate is required | `mcp__db__run_query` with the hint | `mcp__db__get_record` with the hint | `mcp__db__ping` with the hint | without the hint, `run_query` with `DROP TABLE users` passes | too strict, too loose |
| `internal-error` | the gate itself fails; it cannot tell what the call is, so it fails closed | invalid hook JSON (exit 2) | the same input on Claude Code gives a message only | none found | none found | fits |

No real host payload is known to carry the required-gate hint (source-traced), so `structured-unknown-required` may never fire live.

## Exceptions that let a mutation pass

| Exception | Passed | Stopped (near miss) | Verdict |
| --- | --- | --- | --- |
| Create a pull request (any host) | `mcp__gh__create_pull_request`, also on Claude Code `always-ask` | `mcp__gh__merge_pull_request` | fits |
| Codex: edit a PR title or body | update with `title` | update with `state: closed` | too strict: a closed PR can be reopened |
| Codex: comment on an issue | exact comment form | the same call with one extra field | too strict: a comment can be deleted |
| Codex: close an issue as completed | exact close form | close as `not_planned` | too strict: a closed issue can be reopened |
| Codex: create an issue | with `repository_full_name` | the same call without a repository | fits |

## Known limits

- One call is read at a time. A script that is downloaded in one call and run in the next passes.
- Not read: `ssh host "rm -rf …"`, code inside `python -c` or `node -e`, scripts in files, `echo "DROP TABLE x" | psql`, and a command built from variables.
- A secrets file under another name, or one that is committed and then pushed, passes.
- `git branch -D`, `git stash drop` and restoring one named file pass on purpose: the loss is small or git can still recover it.
- `structured-mutate` still stops harmless changes on Codex and Antigravity, for example creating a draft or a note. Which of these count as irreversible is not decided yet.
- Codex and Antigravity have no verified way to ask, so a match there is a stop. The person can run the command.

## Evidence

[action-gate-commands.test.js](../../ci/action-gate-commands.test.js) runs the examples above through the classifier and the hook script. No command in an example is executed. On 2026-12-25 one live Claude Code run (2.1.358, macOS, plugin loaded from the working tree) sent a fake `.env` to a closed local port, and the user message appeared. Before release, about 14,500 shell commands from past sessions on one machine were classified with the old and the new rules: about 90 no longer match (single files, quoted or written text, branch names, rebuilt folders, and three deletes that a quoted text sent to another machine), and 24 more match: 23 real deletes and the test upload above.
