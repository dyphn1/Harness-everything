# Action gate rules

The line: the gate may stop only what is **irreversible or security-sensitive**. Everything else is a reminder. There is one exception, decided by the owner on 2026-12-27: `wait-finds-itself`, a wait that can go on for ever. A wait that ends in any case only gets a reminder.

This page describes what [action-gate.js](../../hooks/scripts/action-gate.js) and [action-gate-rules.json](../../hooks/scripts/action-gate-rules.json) match since [#745](https://github.com/dyphn1/Harness-everything/issues/745). The owner decided on 2026-12-25 that the gate also covers secrets files and downloaded scripts, and that a high-risk action needs an explicit yes. The aim is to catch the common forms cheaply, not every spelling. Someone who wants to get around the rules can.

## What a match does

The role decides first, then what can be repaired ([GATE-003](../adr/GATE-003-host-decides-permission.md#amendment-the-role-decides-first)).

| Class | Coordinator or person on Claude Code | The same on Codex or Antigravity | Worker, on every host |
| --- | --- | --- | --- |
| Unclear | Stops, and tells the agent how to write it | The same | Stops, and tells the agent how to write it |
| Banned | Stops, and names the safe form | The same | Stops |
| Irreversible | Asks **every time**, in every permission mode | Stops | Stops |
| Repairable | Records it, and the permission mode decides; `always-ask` asks | Records it, and the permissions of the host decide; `always-ask` stops | Stops |
| `wait-finds-itself` | Stops | Stops | Stops |

When a command matches several rules, the most severe class decides. A host that Harness does not know stops every match. Calls that reach the gate: `Bash`, `PowerShell` and `mcp__*` on Claude Code; `Bash`, `apply_patch` and `mcp__*` on Codex; `run_command`, as `Bash`, on Antigravity.

- Codex and Antigravity call every shell `Bash`, also when PowerShell runs the command. On Windows the gate therefore reads their commands both ways, as Bash and as PowerShell, and combines both readings (`unclear` wins; only when the command uses `$env:` or a `Verb-Item` cmdlet are `unclear` results from the Bash reading left out). No rule lists `apply_patch`, so a patch passes, with one exception on Codex: a patch that would write the placeholder of a hidden secret into a file that holds the real one is stopped. OpenCode has no action gate.
- A broken rule table keeps the same rules: the built-in fallback equals the JSON table, and a test compares them.

## Who runs the call

A worker is stopped in every class and told to name the action in its report ([#796](https://github.com/dyphn1/Harness-everything/issues/796)).

| Signal | Who sets it | Covers |
| --- | --- | --- |
| `HARNESS_ROLE=worker` in the environment | `harness dispatch`, or your own launcher | Every program that it starts, on every host |
| `agent_id` in the hook input | Claude Code, Codex | Their built-in subagents |
| `conversationId` differs from `rootConversationId` | Antigravity | Its built-in subagents |

Without a signal the record has `role: null`: a coordinator or a person. The record also keeps the names of the input fields, without their values, so that a changed host is noticed. Codex 0.180.0 and Antigravity 1.6.4 were measured live on Windows on 2026-12-28; for Claude Code, a [recorded session](../../benchmarks/results/live-host/claude-325-3b-s2b/README.md) has the field on the Bash calls of a subagent only.

## Irreversible actions

- **No memory.** A yes holds for one call. The same call asks again.
- Where nobody can answer, such as `claude -p`, the call does not run.
- Any matched command that names a secrets file is irreversible, for example `kubectl apply -f server.key`.

**The gate asks where an operation acts.** These three rules apply to deletes, moves and other actions, in every spelling:

1. **Protected places always ask**, including inside a safe place. These include secrets files, `.git`, the home folder, hidden first-level folders below home except `~/.cache`, each safe root, and every folder above a safe root.
2. **Safe places pass.** The current worktree, another worktree of that repository, host-declared writable folders, system temp in both spellings, on macOS and Linux also `/tmp` and `/var/tmp` (even when the home folder lies below it, while the home folder itself stays protected), session scratch, configured Harness scratch and `~/.cache` are safe. What lies in `~/.cache` can be made again, so a copy of a repository there can be deleted with its `.git`; a secrets file in it still asks, also in a folder named `build` or `dist` (only `node_modules` is skipped), and `"!<full path>"` in the `scratch` list of `~/.harness/config.json` protects a folder. A folder above a working folder still asks, and when `~/.cache` is a link it is no safe place. Null devices (`/dev/null`, `NUL`) have no place and pass. For `find`, each search folder is the place. A safe root itself passes when a name or path filter is given. In a safe root, `git clean` runs a dry run and asks only if it names a protected file; `git -C <folder> mv` checks `<folder>` the same way.
3. **Every other place asks. If the place cannot be read, the call returns to the agent.** Every delete and move target in the command (including PowerShell comma-separated lists outside quotes) is checked, and an unreadable place wins over everything. An absolute target is judged alone. The message says the place cannot be read and asks for a full path or `cd <full path> &&` before the action. The same happens when a `cd` before it leaves several possible folders and not all of them are safe: the agent knows which one it means, the user does not.

A write into `.git` asks, except to `.git/info/exclude`, the local ignore list.

For wildcards (`*`, `?`, `[...]`, `{a,b}`), the place is the folder before the first wildcard part, with trailing parts kept so `*/.git` stays protected; `..` behind a wildcard is unreadable. When the wildcard part is the last part, it is also matched against existing names in that folder and any protected match (such as `.env*`, `.env.*`, `*.pem` or `.g*`) asks. When the last part is only `*`, `*.*` or `.*`, the place is that folder itself, so `rm -rf *` in a working folder root asks while `rm -rf dist/*` and `rm -rf <temp>/x/*` pass.

A recursive delete of an existing working folder checks up to 2,000 entries for a secrets file or `.git`, skipping cache folders; deletes below temp, session scratch or configured scratch skip this scan. A match asks. Reaching the limit without a match passes.

For variables, `$TEMP`, `$TMP`, `$TMPDIR`, `$HOME` and `$USERPROFILE` read the hook environment (case-exact in Bash; `$env:` in PowerShell only). Single assignments, chained values (`S=<temp>/x; T="$S/y"`), `"$(mktemp -d)"` and `${T:?}` count; `${T:-x}`, `$` inside single quotes and here-document bodies do not expand.

Writes have one narrow rule: a write (including redirects without a space, such as `>.env` or `2>.env`) to a protected secrets file or `.git` asks. Every other write passes, including one whose target cannot be read; redirects do not count as targets for deletes, moves or `cd`. For PowerShell and `cmd` deletes, only `/s`, `/q` and `/f` are dropped as options.

The deliberate cost is that deletes of uncommitted work and notes inside a working folder pass without a question. The gate asks about the place where an operation acts, not the verb or its spelling.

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

A known program is read by its plain name: `git.exe`, `npm.cmd` and `"C:\Program Files\Git\cmd\git.exe"` count as `git` and `npm` (#779, #782). The text of `cmd /c` and `powershell -Command` is read as a command too.

The audit record still holds the hash of the exact command, not of the prepared text.

## Shell rules

| Rule | Matches | Passes |
| --- | --- | --- |
| `git-force-push` | `git push --force`, `-f`, `+ref` | `git push origin docs/hand-off`, `--dry-run`, `--help` |
| `git-remote-delete` | `git push origin --delete x`, `:x`, `--mirror` | `git push origin main` |
| `git-reset-hard` | `git reset --hard` | `git reset --keep` |
| `git-discard-changes` | `git checkout -- .`, `git checkout -f`, `git restore .`, `git restore --staged --worktree .` | One named file, `git restore --staged .` |
| `git-stash-clear` | `git stash clear`: passes, and on Claude Code and Codex the agent gets the ids of the stashes (up to 50), which bring them back (a hint how to find it when the gate is not sure that the list is complete); asks when the same command also runs `git prune` or `git gc --prune=…` | `git stash drop` |
| `git-clean-force-delete` | `git clean -f`, `-fd`, `-fX`; in a safe root a dry run checks for protected files | `git clean -nfd`, a safe root with no protected file in its dry run |
| `recursive-delete` | `rm`, `rmdir`, with or without recursive flags; asks by place | a safe place |
| `find-delete` | `find … -delete`, `find … -exec rm`; asks by search folder | a safe search folder; the safe root itself with a name or path filter |
| `powershell-recursive-force-delete` | `Remove-Item` and its aliases, `cmd /c rmdir` and `cmd /c del`; asks by place | a safe place, `-WhatIf` |
| `sql-destructive-ddl` | `DROP TABLE`, `DATABASE` or `SCHEMA`, `TRUNCATE`, `DELETE FROM` without `WHERE` | `truncate -s 0 app.log` |
| `package-publish` | `npm publish` and the same in pnpm, yarn, cargo and poetry, `twine upload`, `docker push` | `--dry-run` |
| `github-release-create` | `gh release create` | `--draft` |
| `github-delete` | `gh repo delete`, `gh release delete` | `gh release view` |
| `production-deploy` | `kubectl apply`, `terraform apply`, `helm upgrade` or `install`, other deploy commands | `--dry-run=client`, `npm run deploy:docs` |
| `external-delete` | `kubectl delete`, `terraform destroy`, `helm uninstall` | `--dry-run=client` |
| `access-change` | `gh secret set` or `delete`, `gh repo deploy-key add`, `kubectl create secret`, `role` or `rolebinding` | `gh secret list` |
| `secrets-file-send` | A secrets file uploaded or piped by `curl`, `wget`, `scp`, `rsync`, `nc`, `ssh`, a cloud copy, `gh gist create` or `gh release upload`; its content in a GitHub issue, pull request or comment (`--body-file .env`, `"$(cat .env)"`, `cat .env \| gh …`) | `cat .env`, a text that only names the file, `curl --key client.key`, `scp host:.env .`, `.env.example`, `id_rsa.pub` |
| `environment-send` | `env \| curl -d @- …`, `printenv \| nc …`, `curl -d "$(env)" …`, the same into GitHub | `env \| grep PATH`, `env A=1 node a.js \| curl …` |
| `secrets-file-push` | A push that sends a secrets file for the first time: `git push`, `harness push`, `gh repo create --push`, also when a later commit deletes the file, and `git add .env && git commit … && git push` | A file that this remote has already, `--dry-run`, `--tags` without such a tag, `git add` and `git commit` alone |
| `secret-value-send` | A key or another secret value in the text of a `gh` post | `curl -H "Authorization: Bearer $KEY"` |
| `remote-script-run` | `curl … \| sh`, `iwr … \| powershell -`, `bash <(curl …)`, `sh -c "$(curl …)"`, a download that the same command runs | `curl … \| python3 -m json.tool`, `curl -o file` |
| `github-make-public` | `gh repo edit --visibility public` | `--visibility private` |
| `wait-finds-itself` | A loop of simple commands whose only end is that `pgrep -f <text>` finds nothing, when the text is found in the command itself: `while pgrep -f codex; do sleep 5; done`, the same with `until ! pgrep`, and `while true; do pgrep -f codex \|\| break; …`. Always stopped, on every host that has the gate; the message names `harness wait`. On Linux one such wait finds itself; on macOS two waits for the same thing find each other | A loop with another end: `for i in $(seq 60)`, a second condition, a pipe behind `pgrep`, a `timeout` around it, or any command in its body except `sleep`, `echo`, `printf`, `date`, `uptime`, `true` and `:`. Such a wait can still go on for ever, but the gate cannot be certain, so on Claude Code and Codex the model only gets a reminder. Also `pgrep -f '[c]odex exec'`, `pgrep -x codex`, a pattern in a variable |

| Class | Rules |
| --- | --- |
| Banned | `git-reset-hard`, `git-discard-changes` |
| Repairable | `git-force-push`, `git-remote-delete`, `package-publish`, `github-release-create`, `production-deploy`, `git-stash-clear` without a `git prune` or `git gc --prune=…` beside it |
| By place | `git-clean-force-delete`, `recursive-delete`, `find-delete`, `powershell-recursive-force-delete` |
| Irreversible | every other rule |

**Secrets files:** `.env` and `.env.<name>` (not `example`, `sample`, `template` or `dist`), private SSH keys, `*.pem`, `*.key`, `*.p12`, `*.pfx`, `*.jks`, `*.keystore`, `.npmrc`, `.netrc`, `.pgpass`, `.pypirc`, `.git-credentials`, the start files of a shell (`.zshrc`, `.zprofile`, `.bashrc`, `.profile`, `.envrc` and the like), `.aws/credentials`, `.kube/config`, `credentials.json` and service account files.

**Your choice for secrets that would leave the machine.** `~/.harness/config.json` holds it for all projects:

```json
{ "secretsLeaving": "deny" }
```

| Value | `secrets-file-send`, `secrets-file-push`, `environment-send`, `secret-value-send` |
| --- | --- |
| `"ask"` (default) | asks every time; a host that cannot ask, such as Codex, stops the call |
| `"deny"` | always stopped |

There is no value that lets them pass without a question. Any other value, or a file that cannot be read, counts as `"ask"`, and the question says so.

**Adding is free, pushing is asked** (owner, 2026-12-27). `git add` of a secrets file can be undone, so on Claude Code and Codex it only gives the model a reminder. The push cannot be undone. What a push sends is read from the settings of git (`push.default`, `remote.<name>.push`, `remote.pushDefault`); a name that is not known, such as `$BRANCH`, counts as any branch or tag. When the same command switches, merges or does another step before the push that can change what is sent, the gate does not guess: any secrets file in the repository that the remote does not have is asked about, and the message says to run the push on its own, which is read exactly. Limits: only the file name counts, not the content; the remote is known from its tracking branches, and one without any counts as if it had what every other remote has. A search that takes longer than three seconds looks at the files of the present commit only.

**Reading is free, sending is asked** (owner, 2026-12-26). Work needs these files, so reading one never asks. On Claude Code the values are also hidden from the model ([secrets in tool output](../hosts/platform-capabilities.md#secrets-in-tool-output)).

## Structured tool rules

Publish, deploy and merge are repairable. Delete, send, a change of secrets, permissions or collaborators, an overwrite or reset, and an unknown action that a workflow wants gated are irreversible.

These decide the action from the tool name. The name of the server is ignored. Arguments matter only for a self-declared action and for making a repository public. Claude Code and Codex send `mcp__*` calls to them.

A call can also carry a declared action. A declaration in the tool input is written by the model, so it can only make the gate stricter. Tested in `ci/action-gate.test.js`.

| Rule | Matches | Stopped | Passed (near miss) | Too strict (stopped) | Too loose (passed) | Verdict |
| --- | --- | --- | --- | --- | --- | --- |
| `secret-value-send` | a key or another secret value in the arguments of an MCP tool that does more than read | `mcp__slack__send_message` with a key in the text | the same with "use the key from .env"; a search | a local tool that types a key into a login page | a key without a known form that is in no environment variable | fits |
| `structured-delete` | name has `delete`, `remove`, `destroy`, `drop`, `purge` | `mcp__db__delete_record`, `mcp__db__deleteRecord` | `mcp__db__get_record` | none found | `mcp__db__get_and_delete_record` (read wins) | too loose |
| `structured-publish` | `publish`, `create` with `release` | `mcp__reg__publish_package` | `mcp__reg__list_published` | none found | none found | fits |
| `structured-deploy` | `deploy`, `promote`, `apply_production` | `mcp__ci__deploy_service` | `mcp__ci__get_deploy_status` | none found | none found | fits |
| `structured-send` | `send`, `email`, `message`, `notify` | `mcp__slack__send_message` | `mcp__slack__read_message` | none found | none found | fits |
| `structured-mutate` | `merge`, unless it only creates or edits a merge request, `overwrite`, `reset`, `secret`, `permission`, `collaborator`, or a repository made public | `mcp__gh__merge_pull_request` | `mcp__gh__create_pull_request`, `mcp__docs__update_page`, `mcp__mail__create_draft` | none found | an overwrite whose old content the service does not keep | fits |
| `structured-unknown-required` | unknown action while the payload says a gate is required | `mcp__db__run_query` with the hint | `mcp__db__get_record` with the hint | `mcp__db__ping` with the hint | without the hint, `run_query` with `DROP TABLE users` passes | too strict, too loose |
| `internal-error` | the gate itself fails; it cannot tell what the call is, so it fails closed | invalid hook JSON (exit 2) | the same input on Claude Code gives a message only | none found | none found | fits |

No real host payload is known to carry the required-gate hint (source-traced), so `structured-unknown-required` may never fire live.

## Changes that can be undone

Creating or editing something, such as a pull request, an issue, a draft or a page, is left to the host on every platform, also when it closes the item. The owner decided this on 2026-12-25. The audit still records the call. If the workflow explicitly requires a gate, the call is gated.

## Known limits

- The gate protects against mistakes, not against evasion. It does not simulate the shell. When a function, `eval` or a sourced file can change the folder, or cannot be read, a relative target of a delete or source of a move after it returns to the agent, which names the full path. An absolute target is judged alone.
- One call is read at a time. A script that is downloaded in one call and run in the next passes.
- Not read: `ssh host "rm -rf …"`, code inside `python -c` or `node -e`, scripts in files, `powershell -EncodedCommand`, `powershell Remove-Item …` without `-Command`, .NET calls such as `[IO.Directory]::Delete(…)`, `echo "DROP TABLE x" | psql`, and a command built from variables.
- A secrets file under another name passes. The reminder at `git add` leaves out a file that is in the index already, and does not read a variable as a path.
- A long text in `"$(cat <<'EOF' … EOF)"` is read as text only when its brackets and quotes have partners. One that has an apostrophe, double quotes and `` `env` `` or `` `cat .env` `` together asks without need. Put the text in a file and use `--body-file`.
- A copy made first (`env > a.txt`, then `curl -d @a.txt`) passes.
- `git branch -D`, `git stash drop` and restoring one named file pass on purpose: the loss is small or git can still recover it.
- On Codex and Antigravity a person who wants a stopped action has to run it.
- A package or a deploy that carries a secrets file is only noticed when the command names the file.
- What an earlier part of the same command does to the files is not seen, except `mv` and Git commands before `git clean`.
- The recursive scan stops after 2,000 entries and skips cache folders. A protected file below a skipped cache folder is not found by that scan.
- Shell text inside scripts or encoded commands is not read. Only the command forms listed above are classified.
- The role protects against mistakes. A worker that removes its signal counts as the coordinator.

## Evidence

[action-gate-commands.test.js](../../ci/action-gate-commands.test.js) runs the examples above through the classifier and the hook script. No command in an example is executed. On 2026-12-25 live Claude Code sessions (2.1.358, macOS, plugin loaded from the working tree) sent a fake `.env` to a local server. In auto mode the first run asked, and after the approval the second run only showed the message. `claude -p` refused the call although `curl` was allowed. Before release, about 14,500 shell commands from past sessions on one machine were classified with the old and the new rules: about 90 no longer match (single files, quoted or written text, branch names, rebuilt folders, and three deletes that a quoted text sent to another machine), and 24 more match: 23 real deletes and the test upload above.
