# Privacy Notice

**Harness Everything** (npm package `harness-everything`, CLI `harness`) is an open-source AI Agent Behavior and Orchestration Runtime (AI Agent Harness) providing skills, routing, lifecycle hooks, and host plugins for coding agents. Only the public OpenAI Skills-only submission artifact (`submission/openai/`) is distributed as skills-only without local lifecycle hooks.

## Data handled by the runtime

Harness Everything does not operate a hosted backend, require an account with the project, or include a bundled third-party app/MCP connection. The packaged skills, routing, and hooks run locally in the host environment and may guide the coding agent to read files, write files, run development commands, and produce verification evidence in the workspace.

The project does not collect or transmit workspace content, prompts, source code, credentials, or usage telemetry to the Harness Everything maintainers or any remote server.

## Host and third-party services

Claude Code, OpenCode, Codex, ChatGPT, GitHub, package registries, command-line tools, and any other services used by the host or explicitly invoked during a workflow have their own privacy practices. Installing Harness Everything does not change those services' permissions or privacy policies.

Users should review commands, tool permissions, connected apps, and repository content before allowing an agent to perform actions that may transmit data outside the local environment.

## Local data mechanisms

Harness Everything maintains **two distinct local data mechanisms**, both of which stay on your machine and never send data over the network:

### 1. Local Telemetry (content-free operational metrics)

Harness telemetry is a local operational evidence layer for invocation counts, completion statuses, and timing metrics (`skillLoadDurationMs`, `activeWindowMs`, `attributedToolDurationMs`).

- **Content-free:** Records skill/runtime metadata only (skill name/version, host, locally hashed session/turn/agent IDs, random invocation ID, tool name without arguments, status/retry count, timings, and short reason codes).
- **No prompts or messages:** The telemetry sink explicitly rejects content-bearing fields (prompts, source/code contents, command/tool arguments, file paths, transcripts, messages, email/user identity).
- **Location:** `~/.agents/harness-everything/workspaces/<workspace-key>/state/telemetry/events.jsonl` (outside project files; not committed automatically).
- **Network:** Never sends data over the network.
- **Disable:** Set `HARNESS_TELEMETRY=off` in the environment to disable local telemetry writes.

### 2. Local System One Observations (routing/learning records)

To improve Harness routing, System One observation hooks/plugins are **enabled by default** on supported hosts (Claude Code, Codex, and OpenCode V2) and record per-turn routing and outcome data locally:

- **What is stored:**
  - **Text store (`text/<sha256>.json`):** The user `prompt` and the `previous` assistant message (truncated to 2 KB). Email addresses and home-directory paths are redacted before storage; however, this redaction is **not** comprehensive secret, credential, token, or PII removal.
  - **Session state:** Temporary text-bearing session state (the previous-message tail and an unfinished turn's prompt) is also stored locally until the turn completes or expires.
  - **Index (`observations-index.json`):** Hashed session/turn IDs, host, timestamp, router output/System One scores, `scope.taskTerms` (normalized terms derived from the prompt for retrieval of similar past turns), behavior counts and categories (files written, distinct repositories written, files created, command classes, skills loaded/read, subagents started — never command text or file contents), and the turn's self-report label line.
- **Location:** `~/.agents/harness-everything/system-one/observations/` (or `HARNESS_OBSERVATIONS_DIR` if set), outside every workspace (never written under `memories/repo`).
- **Retention & expiry:**
  - **Text and text-bearing session state (180 days):** Text records (`text/<sha256>.json`) and text-bearing session state (previous-message tails and unfinished prompts) expire **180 days** after capture (`validUntil`). Finishing or recovering an old turn does not renew that deadline. Once expired, text blobs are deleted when no active record references them and are skipped on read by exporters and review tools.
  - **Index and derived metadata (retained):** Expiration applies only to stored text; the index record in `observations-index.json` — including labels, behavior counts, metadata, and derived fields such as `scope.taskTerms` — is retained after text expiry.
- **Network:** Nothing is uploaded and there is no remote collection. Records leave the machine only if you copy or export them yourself.
- **Disable:** Set `HARNESS_OBSERVATIONS=off` in the environment passed to hooks/plugins. (On OpenCode V2, `HARNESS_OBSERVATIONS=off` disables observation capture while routing injection remains active.)

## Other local state

Some Harness workflows may write local runtime state or project artifacts needed for routing, verification, or recovery. These files stay in locations controlled by the user and the host environment unless another tool or service is explicitly used to share them.

## Changes

If a future release adds a hosted service, remote telemetry, external app, or MCP integration that changes data handling, this notice must be updated before that capability is published.

For questions or reports, use the repository issue tracker: https://github.com/dyphn1/Harness-everything/issues
