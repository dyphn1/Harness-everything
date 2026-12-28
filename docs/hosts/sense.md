# Check your workspace with harness sense

Run `harness sense` from the directory where you plan to work. Repeat it after switching repositories or worktrees. On a host without hooks, run it at the start of a session.

```sh
harness sense
```

Without a global installation, use `npx harness-everything sense` or `npx.cmd harness-everything sense` in Windows PowerShell.

| Output | What to check |
| --- | --- |
| OS, host, repo | Confirm the detected host and repository. |
| cwd, branch, worktree | Check the relative directory and whether you are in the main or a linked worktree. |
| test | See which tests cover the changes and the full suite when available. Run the checks separately. |
| Experiences | Read up to three matching session-start lessons. Use `harness exp list` to inspect the list. |

In a submodule, run the tests there. Once the work is complete, record the new submodule commit in the parent repository.

For scripts, `harness sense --json` returns the environment fingerprint, including `repo_root`, `cwd_rel`, `worktree` and the project `test_cmd` when detected. Use the plain output for matched lessons and affected tests.
