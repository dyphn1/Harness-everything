# Harness Guidance and Verification Plugin for OpenCode

Adds edit tracking, verification reminders, prompt routing, and observation hooks for OpenCode.

> **Support and evidence boundary:** Harness supports the **OpenCode V2 plugin API only**; OpenCode 1.x / V1 is unsupported (#453). The plugin is covered by deterministic V2 mechanism tests. What was seen live, on which version and system, and what was not, is listed in [platform capabilities](../docs/hosts/platform-capabilities.md); no minimum patch version is established. Standalone `opencode run` exits before verification finishes. Retained historical/unsupported V1 evidence documents project-scope `.js` loading and edit/verification state on OpenCode 1.18.31 (macOS) — [live-host evidence](../benchmarks/results/live-host/opencode-2026-09-16/README.md). That retained snapshot is historical and does not establish current V2 capability: its final state was post-reset; the hard-lock was only an interactive observation with no retained blocked-tool trace. Reflection was operator-seeded, then agent-rewritten, so no behavioral-effectiveness claim is made. The current plugin does not force reflection or block edits based on verification history. Global scope, npm-package installation, and other host versions remain unverified. See [`../docs/hosts/platform-capabilities.md`](../docs/hosts/platform-capabilities.md).

## Problem

Harness keeps workflow and productivity guidance advisory on both Claude Code and OpenCode. Explicit permission boundaries remain independent contracts. In OpenCode, skills
only SUGGEST rules (soft guidance). This means:
- Under pressure, agents can bypass skills
- Verification can be skipped

## The plugin

**File:** `index.mjs` - the OpenCode V2 ESM plugin entrypoint. Harness targets
the OpenCode V2 plugin API only; OpenCode 1.x / V1 is unsupported, and the
module's only public surface is its V2 default export
`{ id: "harness.enforcement", setup(ctx) }`. There is no manifest-to-script
mechanism; an earlier version of this plugin assumed one (a `plugin.json`
mapping event names to standalone scripts) and opencode never invoked it -
see issue #37 for how that was found and fixed. **Naming caveat (issue
#127):** opencode's discovery glob only matches `*.js`/`*.ts`, so the file
must be copied to a `.js` name when installed - see Installation below.

It implements edit tracking, verification reminders, prompt/context routing,
and observation hooks through the OpenCode V2 plugin context:

`setup(ctx)` registers `ctx.session.hook("prompt|context")`,
`ctx.tool.hook("execute.before|after")`, and `ctx.event.subscribe()` and wires
them into a private internal enforcement core. Copying this one file into
`.opencode/plugins/` under a `.js` name is enough for opencode to discover and
invoke it; `plugin.json` is only a repository inventory and is not an opencode
runtime manifest. Prompt injection and observation capture resolve the canonical
`harness-everything/scripts/prompt-route.js` and
`hooks/scripts/lib/observations.js` from an ancestor Harness checkout/runtime.

### 1. Edit tracking (`tool.execute.after`)

Fires after every `edit`, `write` or `apply_patch` tool call and marks
verification as pending.

### 2. Verification reminder (`ctx.event.subscribe()`, on `session.execution.succeeded`)

OpenCode has no "before complete" hook to block the way Claude Code's Stop
hook does. `session.execution.succeeded` (carrying `data.sessionID`) - fired
when the agent's turn completes in OpenCode V2 - is the closest analog, and it
cannot be blocked. So when it fires with verification still pending, the plugin
runs the available `npm test` / `npm run lint` / `npm run build` scripts right
there, and on failure calls `ctx.session.prompt()` to push a synthetic follow-up
message into the session - prompting the agent to keep working instead of
stopping with unverified edits.

The async runner streams stdout/stderr and gives the **whole ordered sequence**
(`test`, `lint`, `build`) one wall-clock budget: 10 minutes by default, overridden
by `HARNESS_VERIFY_TIMEOUT_MS`. It reports progress every 15 seconds in the
plugin log. No later script starts after the budget expires. Each run is
classified as `pass` (exit 0), `test_failure` (a real nonzero exit), `timeout`
(the sequence deadline expired), or `execution_error` (spawn failure, external
signal, or cancellation). The follow-up describes the verification outcome.

| Resource | Bound / behavior |
|---|---|
| Retained output | First and last 2,000 characters per stream; the final diagnostic shares a 2,000-character budget across streams, plus labels/elision markers |
| Timeout/cancel | Terminate the shell/npm/script process group, then force-kill after 150 ms on POSIX; Windows uses `taskkill /T /F` |
| Concurrent lifecycle | Duplicate turn-completion events share the active run; a code edit or session reset aborts it; a completion arriving during cancellation waits for cleanup before verifying the newer edits; the V2 event stream continues consuming cancellation events; disposal awaits active child cleanup; stale results cannot clear newer edits or recreate deleted state |

The event loop remains available while scripts run. The output-retention limit
never becomes a check verdict. Mechanism tests cover large output, shared
budget, child cleanup and concurrent hooks; these are deterministic mechanism
evidence, not a new live-host verification claim. Processes deliberately
escaping the process group are outside this cleanup boundary.

Completion handling is bounded: after a failed verification, the plugin records
that the follow-up is pending and ignores repeated `session.execution.succeeded`
events until a new code edit arrives. If prompt delivery fails, the exact
follow-up text is saved and retried on the next completion event without
re-running verification.

## Installation

For a user installation, run `npx harness-everything install --opencode` or `npx.cmd harness-everything install --opencode` in PowerShell. Use `harness update --host opencode --dry-run` to inspect the plan. Existing files that differ from both the package and the recorded installation require manual review. Restart OpenCode after installation. The manual recipes below remain available for a checkout.

**OpenCode V2 plugin API only:** the module default-exports
`{ id: "harness.enforcement", setup(ctx) }` and registers
`ctx.session.hook("prompt|context")`, `ctx.tool.hook("execute.before|after")`,
plus `ctx.event.subscribe()` through the OpenCode V2 plugin context. No named
V1 factory, host `session.idle`, or legacy session-id event fallback is
exported or supported; OpenCode 1.x / V1 is unsupported. OpenCode V2 rejects
named-export-only plugins with `Plugin must export a default definition with an
id and an effect or setup function` (SchemaError at `["default"]`).

### Workflow tool permission

The plugin registers `harness_workflow` on OpenCode V2. The tool uses the
controller's validation and receives the session from OpenCode. Add this
ordered permission rule after any matching broad deny; keep
`external_directory` denied and the shell allow list unchanged:

```json
{"action":"harness_workflow","resource":"*","effect":"allow"}
```

The tool checks that permission for the current session and agent before it
invokes the controller. If the tool cannot register, the injected contract
continues to show the existing controller command.

When OpenCode runs on Bun, its Harness router needs `node` on the OpenCode
process's `PATH`. Run `node --version` from the same environment that launches
OpenCode and check it against the [Harness Node.js baseline](../docs/engineering/repository-contract.md).
If the router cannot start or load, OpenCode still admits prompts and logs a
`router-unavailable` warning with a reason and per-plugin count.

The installed entry and runtime bundle have a fixed layout. OpenCode discovers
the single plugin entry at `plugins/harness-enforcement.js`; the complete flat
Harness bundle sits beside that `plugins/` directory as `harness-everything/`.
The bundle is copied from `plugins/harness-everything/` in this checkout and
includes its hidden package markers. Git holds only a part of that folder: run
`npm ci` and `npm run plugin:sync` in the checkout first. Keep the entry's `.js` filename.

At entry load, the plugin checks symbolic links once in the selected skill
scripts, `hooks/scripts/`, and `scripts/lib/` runtime trees. Broken, cyclic, or
cross-artifact links make the runtime unavailable before any artifact runtime
module is loaded; in-artifact links are allowed. This check assumes the
installed trees stay stable after load. It does not prevent later replacement,
sandbox runtime code, or guarantee arbitrary imports inside a trusted bundle.

Set `HARNESS_SOURCE` to the root of this checkout. The global recipe uses
`$XDG_CONFIG_HOME/opencode` when `XDG_CONFIG_HOME` is set, otherwise
`$HOME/.config/opencode`:

<!-- opencode-install:global -->
```bash
: "${HARNESS_SOURCE:?Set HARNESS_SOURCE to the root of this Harness checkout}"
CONFIG_HOME="${XDG_CONFIG_HOME:-$HOME/.config}"
OPENCODE_CONFIG="$CONFIG_HOME/opencode"
if [ "$CONFIG_HOME" = "$HOME/.config" ]; then
  (
    cd "$HARNESS_SOURCE"
    mkdir -p ~/.config/opencode/plugins
    cp opencode-plugin/index.mjs ~/.config/opencode/plugins/harness-enforcement.js
  )
else
  mkdir -p "$OPENCODE_CONFIG/plugins"
  cp "$HARNESS_SOURCE/opencode-plugin/index.mjs" "$OPENCODE_CONFIG/plugins/harness-enforcement.js"
fi
mkdir -p "$OPENCODE_CONFIG/harness-everything"
cp -R "$HARNESS_SOURCE/plugins/harness-everything/." "$OPENCODE_CONFIG/harness-everything/"
```

For an external project, set `HARNESS_PROJECT` to its root. This places the
same entry and complete bundle below that project's `.opencode/` directory:

<!-- opencode-install:project -->
```bash
: "${HARNESS_SOURCE:?Set HARNESS_SOURCE to the root of this Harness checkout}"
: "${HARNESS_PROJECT:?Set HARNESS_PROJECT to the external project root}"
OPENCODE_CONFIG="$HARNESS_PROJECT/.opencode"
if [ "$HARNESS_PROJECT" = "$HARNESS_SOURCE" ]; then
  (
    cd "$HARNESS_SOURCE"
    mkdir -p .opencode/plugins
    cp opencode-plugin/index.mjs .opencode/plugins/harness-enforcement.js
  )
else
  mkdir -p "$OPENCODE_CONFIG/plugins"
  cp "$HARNESS_SOURCE/opencode-plugin/index.mjs" "$OPENCODE_CONFIG/plugins/harness-enforcement.js"
fi
mkdir -p "$OPENCODE_CONFIG/harness-everything"
cp -R "$HARNESS_SOURCE/plugins/harness-everything/." "$OPENCODE_CONFIG/harness-everything/"
```

For the existing in-checkout project shortcut, set `HARNESS_PROJECT="$HARNESS_SOURCE"`
and run the external-project block. OpenCode still loads the plugin from
`.opencode/plugins/`, while the adjacent `harness-everything/` directory is the
flat runtime bundle required by that installed entry.

Restart OpenCode after copying so the plugin is discovered at startup.

The destination extension matters: opencode's plugin auto-discovery scans
only `*.js` / `*.ts` files in those directories, so a `.mjs` copy is **silently
never loaded** - no error, no hooks, no state. Keep the `.js` install filename
for current V2 installs (the original extension A/B probe is preserved as
historical evidence in
[`benchmarks/results/live-host/opencode-2026-09-16/probe-control.md`](../benchmarks/results/live-host/opencode-2026-09-16/probe-control.md)).

OpenCode auto-loads `.js`/`.ts` files dropped in those directories at startup -
no `opencode.json` entry needed. Explicit local-file configuration and
npm-package installation are separate installation surfaces and remain
unverified. The command-replay mechanism test executes both recipes in isolated
config and project directories and checks that the copied plugin resolves its
flat bundle; this does not establish live-host installation support.

### Troubleshooting: Harness runtime unavailable

When the runtime cannot be resolved or the router cannot run, OpenCode keeps
admitting prompts and Harness steps aside. The only signs are on the server
side, so a user who reads just the client transcript sees nothing:

```mermaid
flowchart LR
  P["Prompt"] --> R{"Runtime resolves<br/>and router runs?"}
  R -- yes --> OK["Routing context injected"]
  R -- no --> W["stderr warning on the<br/>process running OpenCode"]
  R -- no --> N["One notice per session<br/>in model context only"]
```

| Where | What appears |
|---|---|
| stderr of the OpenCode process (the `opencode serve` terminal, or `opencode run` when it runs without a server) | `[Harness] OpenCode router-unavailable (<reason>; count=<n>)` once per affected prompt; `count` is per reason |
| Model context, once per session | `Harness runtime unavailable (<reason>). Restore it using opencode-plugin/README.md → Installation.` The model may not repeat it to you |
| Harness state | No routing, workflow, observation or ledger state is written for that prompt. The built-in edit and verification tracking still writes `edit-state.json` and `compliance.json` for the session |

Reasons and what to check:

| Reason | Meaning | Check |
|---|---|---|
| `runtime-location-unsupported` | The entry is neither `plugins/harness-enforcement.js` nor `opencode-plugin/index.mjs` in a checkout | Install the entry under a `plugins/` directory, named `.js` |
| `runtime-missing` | No `harness-everything/` bundle beside `plugins/`, or it is not a Harness bundle | Copy the bundle (both `cp` lines of the recipe) |
| `runtime-invalid` | The bundle is not the expected layout, for example a source checkout copied as the flat bundle, or mixed markers | Remove `harness-everything/` and copy it again from `plugins/harness-everything/` |
| `runtime-incomplete-<part>` | A runtime directory or required file is missing, for example `runtime-incomplete-hookScripts` when `hooks/` was removed | Copy the whole bundle again, including hidden files (`cp -R …/.`) |
| `runtime-invalid-<part>-boundary`, `runtime-invalid-link-boundary` | A link points outside the bundle | Replace links that leave `harness-everything/` with real copies |
| `runtime-invalid-broken-link`, `runtime-invalid-link-cycle`, `runtime-invalid-link-target` | A link inside a runtime tree is broken, cyclic, or not a file or directory | Fix or remove the link, or copy the bundle again |
| `runtime-resolver-missing`, `runtime-resolver-unloadable`, `runtime-resolver-invalid`, `runtime-invalid-resolver-boundary` | `scripts/lib/skill-root.js` in the bundle is missing, cannot load, or leaves the bundle | Copy the bundle again from the same checkout as the entry |
| `spawn-failed` | The router process could not start | Check `node --version` in the environment that launches OpenCode |
| `runtime-failed` | The router started but exited non-zero or its input pipe failed | Run `echo '{"prompt":"test"}' \| node <bundle>/skills/harness-everything/scripts/prompt-route.js` by hand: a healthy router prints `[Tier Routing Pre-check]` and exits 0 |

To restore: rerun the global or project recipe above with the same
`HARNESS_SOURCE`, then restart OpenCode. A healthy prompt prints no
`router-unavailable` line.

## Manual verification CLI

**File:** `hooks/verify.js` - a standalone "run available npm scripts" command:

```bash
node opencode-plugin/hooks/verify.js
```

Run it from the workspace under test, never from the Harness repo root - from
there it would re-enter `npm test` from inside `npm test`. The manual CLI retains its synchronous per-command budget and 16 MiB capture
limit; the async sequence budget and streaming behavior above apply to the
plugin only. Keeping its implementation separate preserves the single-file
plugin installation contract.

`plugin.json` records this standalone helper for repository parity checks; it
does not configure opencode. The runtime module is `index.mjs`.

## State and reset contract

State is persisted per workspace and session under
`~/.agents/harness-everything/workspaces/<workspace-key>/state/sessions/<session-id>/`.
The plugin shares this layout with Harness's CJS hooks. A new session ID gets a
new state stream, and `session.created` clears a reused session ID. A
`session.deleted` event removes only that session's state. The old ambiguous
`~/.harness-state/` files are migrated into the first workspace-keyed root that
loads the plugin; conflicting or unsupported entries remain in place for
recovery. Session IDs such as `.` or `..` are hashed
into safe child names, and reset only removes a path proven to remain under the
session root.

## Testing

`ci/hosts-opencode-plugin-behavior.test.js` and
`ci/hosts-opencode-entrypoint-behavior.test.js` import `index.mjs`, enforce the
V2-only default-export contract (`{ id, setup(ctx) }`), and drive the registered
V2 hooks with a mock V2 `ctx` - covering edit → `session.execution.succeeded` →
reminder, repeated failures, legacy pending state remaining inert,
prompt-delivery retry, repeated-completion idempotency, session isolation, reset
behavior, and legacy-state migration.

They do not launch a real opencode process; the tests remain deterministic
hook-sequence checks against the documented and source-verified V2 hook
signatures. A passing test is therefore mechanism evidence, not live-host
loading evidence. The isolated OpenCode 2.1.4 (macOS 26.6.2) V2 lifecycle trace
lives at
[`benchmarks/results/live-host/opencode-2026-11-24-v2-lifecycle/`](../benchmarks/results/live-host/opencode-2026-11-24-v2-lifecycle/),
the limited OpenCode 2.1.4 workspace trace lives at
[`benchmarks/results/live-host/opencode-2026-11-15-workspace/`](../benchmarks/results/live-host/opencode-2026-11-15-workspace/),
the historical/unsupported 1.18.31 archive lives at
[`benchmarks/results/live-host/opencode-2026-09-16/`](../benchmarks/results/live-host/opencode-2026-09-16/),
and `ci/hosts-opencode-plugin-load-packaging.test.js` (npm script
`test:opencode:loadability`) fails any change that reintroduces a
silently-ignored install filename such as `harness-enforcement.mjs`.
Verification reminders need a long-lived server (`opencode serve` + `opencode run --server`); `opencode run --standalone` exits before verification completes.
