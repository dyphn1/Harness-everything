# OpenCode 2.6.7: record the workflow plan through `harness_workflow` (#827)

macOS, 2026-12-29, `opencode run --standalone -m opencode/hy4-flash-free`, isolated home and configuration, a new project with one source file. The permissions were `*` denied, `read` and `edit` allowed, `external_directory` denied, `shell` allowed only for `node --test*`.

| Run | Entry for `harness_workflow` | Tool offered | State of the workflow at the end |
|---|---|---|---|
| with-entry (small task) | yes | yes | `running`, after `plan` and `start` |
| without-entry (small task) | no | no | `pending` |
| with-entry-team (large task) | yes | yes | `running`, after three refused stage lists |

[tool-calls.jsonl](tool-calls.jsonl) has the tool calls in order, with paths removed. The refused stage lists came from fields that the tool did not describe; it describes them since then.

Not shown: Windows, Linux, other models, and the default permissions of OpenCode.
