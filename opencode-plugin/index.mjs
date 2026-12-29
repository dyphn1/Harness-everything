/**
 * Harness Enforcement Plugin for opencode
 *
 * An ESM entry module, because that is what opencode actually loads: a JS/TS
 * file dropped in `.opencode/plugins/` (or referenced from `opencode.json`)
 * that exports a function returning a hooks object. The optional workflow Stop
 * path resolves the packaged sibling Stop consumer. There is
 * no JSON-manifest-to-script mechanism - the old plugin.json + hooks/*.js
 * split assumed one and was never invoked by opencode. See issue #37.
 *
 * Hook mapping (old CLI script -> real opencode hook):
 *   post-edit.js     -> tool.execute.after   (fires once per edit/write/apply_patch)
 *   pre-complete.js  -> event (session.idle) (opencode has no "before complete"
 *                       hook; session.idle is the closest analog - the agent's
 *                       turn just ended. There is no way to *block* that event,
 *                       so pending verification is enforced by running it right
 *                       there and, on failure, pushing a synthetic follow-up
 *                       message via client.session.prompt() to force the agent
 *                       to keep going instead of truly stopping.)
 *   verify.js        -> inlined into the session.idle handler
 *   compliance.js    -> folded into the same state writes, no separate stage
 *
 * The verification runner classifies test failures, timeouts, and execution
 * errors so its follow-up can describe the actual outcome. It does not track
 * failures across edits or gate later tools.
 */

import { homedir } from "node:os"
import { join, dirname, resolve, basename, relative, isAbsolute, sep } from "node:path"
import { readFileSync, writeFileSync, appendFileSync, existsSync, mkdirSync, rmSync, realpathSync, readdirSync, renameSync, statSync } from "node:fs"
import { spawn } from "node:child_process"
import { createHash, randomUUID } from "node:crypto"
import { createRequire } from "node:module"
import { fileURLToPath } from "node:url"

const EDIT_TOOLS = new Set(["edit", "write", "apply_patch"])
// shortcut: the 5s race cannot cancel a pending host lookup, upgrade when OpenCode exposes session.get cancellation.
const SESSION_LOOKUP_TIMEOUT_MS = 5000
const requireFromPlugin = createRequire(import.meta.url)
const PLUGIN_DIRECTORY = dirname(fileURLToPath(import.meta.url))

function boundedArtifactLocation() {
  // The checked-in entry lives at <checkout>/opencode-plugin/index.mjs. An
  // installed single-file entry lives in <config>/plugins/ beside the flat
  // <config>/harness-everything bundle. These are the only supported probes.
  const directoryName = basename(PLUGIN_DIRECTORY)
  if (directoryName === "opencode-plugin") {
    return { root: resolve(PLUGIN_DIRECTORY, ".."), kind: "source" }
  }
  if (directoryName === "plugins") {
    return { root: resolve(PLUGIN_DIRECTORY, "../harness-everything"), kind: "flat" }
  }
  return null
}

function isWithinArtifact(root, file) {
  const rel = relative(root, file)
  return rel === "" || (!isAbsolute(rel) && rel !== ".." && !rel.startsWith(`..${sep}`))
}

function unavailableRuntime(reason) {
  return { kind: "unavailable", root: null, reason, paths: null }
}

function runtimeDirectories(root, kind) {
  const skillScripts = kind === "source"
    ? join(root, "skills", "workflow", "harness-everything", "scripts")
    : join(root, "skills", "harness-everything", "scripts")
  return {
    skillScripts,
    hookScripts: join(root, "hooks", "scripts"),
    library: join(root, "scripts", "lib"),
  }
}

function validateRuntimeLinks(root, directories, files) {
  const startedAt = process.hrtime.bigint()
  const visited = new Set()
  const active = new Set()
  const requiredFiles = new Map(Object.entries(files).map(([name, file]) => [resolve(file), name]))

  function boundaryReason(path) {
    const name = requiredFiles.get(resolve(path))
    return `runtime-invalid-${name || "link"}-boundary`
  }

  function walkDirectory(path, label) {
    let canonical
    try {
      canonical = realpathSync(path)
    } catch (error) {
      if (error?.code === "ELOOP") return "runtime-invalid-link-cycle"
      return `runtime-incomplete-${label}`
    }
    if (!isWithinArtifact(root, canonical)) return boundaryReason(path)
    if (active.has(canonical)) return "runtime-invalid-link-cycle"
    if (visited.has(canonical)) return null

    let info
    try { info = statSync(canonical) } catch { return `runtime-incomplete-${label}` }
    if (!info.isDirectory()) return `runtime-incomplete-${label}`

    active.add(canonical)
    let entries
    try { entries = readdirSync(canonical, { withFileTypes: true }) } catch {
      active.delete(canonical)
      return `runtime-incomplete-${label}`
    }

    for (const entry of entries) {
      const child = join(canonical, entry.name)
      if (entry.isSymbolicLink()) {
        let target
        try {
          target = realpathSync(child)
        } catch (error) {
          active.delete(canonical)
          return error?.code === "ELOOP" ? "runtime-invalid-link-cycle" : "runtime-invalid-broken-link"
        }
        if (!isWithinArtifact(root, target)) {
          active.delete(canonical)
          return boundaryReason(child)
        }

        let targetInfo
        try { targetInfo = statSync(target) } catch {
          active.delete(canonical)
          return "runtime-invalid-broken-link"
        }
        if (targetInfo.isDirectory()) {
          const reason = walkDirectory(target, label)
          if (reason) {
            active.delete(canonical)
            return reason
          }
        } else if (!targetInfo.isFile()) {
          active.delete(canonical)
          return "runtime-invalid-link-target"
        }
        continue
      }

      if (entry.isDirectory()) {
        const reason = walkDirectory(child, label)
        if (reason) {
          active.delete(canonical)
          return reason
        }
      }
    }

    active.delete(canonical)
    visited.add(canonical)
    return null
  }

  for (const [label, directory] of Object.entries(directories)) {
    const reason = walkDirectory(directory, label)
    if (reason) return { reason, durationMs: Number(process.hrtime.bigint() - startedAt) / 1e6 }
  }
  return { reason: null, durationMs: Number(process.hrtime.bigint() - startedAt) / 1e6 }
}

function resolveRuntimeArtifact() {
  const candidate = boundedArtifactLocation()
  if (!candidate) return unavailableRuntime("runtime-location-unsupported")

  let root
  try { root = realpathSync(candidate.root) } catch { return unavailableRuntime("runtime-missing") }

  const layoutDirectories = runtimeDirectories(root, candidate.kind)
  const runtimeDirectoryRoots = {
    router: layoutDirectories.skillScripts,
    hookScripts: layoutDirectories.hookScripts,
    library: layoutDirectories.library,
  }
  const expectedFiles = {
    router: join(layoutDirectories.skillScripts, "prompt-route.js"),
    stopGate: join(layoutDirectories.hookScripts, "workflow-stop-gate.js"),
    observations: join(layoutDirectories.hookScripts, "lib", "observations.js"),
    ledgerMatcher: join(layoutDirectories.hookScripts, "lib", "experience-match.js"),
    harnessState: join(layoutDirectories.hookScripts, "lib", "harness-state.js"),
    localErrors: join(layoutDirectories.hookScripts, "lib", "experience-store.js"),
    localErrorSource: join(layoutDirectories.hookScripts, "lib", "experience-draft-source.js"),
  }

  // Walk only the three runtime trees belonging to this candidate. Resolve and
  // contain every link before importing the shared resolver or any runtime file.
  const linkScan = validateRuntimeLinks(root, runtimeDirectoryRoots, expectedFiles)
  if (linkScan.reason) return unavailableRuntime(linkScan.reason)
  if (process.env.HARNESS_OPENCODE_SCAN_TIMING === "1") {
    console.info(`[Harness] artifact-link-scan-ms=${linkScan.durationMs.toFixed(3)} kind=${candidate.kind}`)
  }

  // Bootstrap only from the resolver inside the entry-relative candidate.
  // The resolver itself may not escape the artifact via a linked file.
  const resolverPath = join(root, "scripts", "lib", "skill-root.js")
  let resolverRealPath
  try { resolverRealPath = realpathSync(resolverPath) } catch { return unavailableRuntime("runtime-resolver-missing") }
  if (!isWithinArtifact(root, resolverRealPath)) return unavailableRuntime("runtime-invalid-resolver-boundary")

  let resolver
  try { resolver = requireFromPlugin(resolverRealPath) } catch { return unavailableRuntime("runtime-resolver-unloadable") }
  if (typeof resolver?.classifyArtifactRoot !== "function") return unavailableRuntime("runtime-resolver-invalid")

  let artifact
  try { artifact = resolver.classifyArtifactRoot(root) } catch { return unavailableRuntime("runtime-invalid") }
  if (!artifact) return unavailableRuntime("runtime-missing")
  if (artifact.kind === "invalid" || artifact.kind !== candidate.kind) return unavailableRuntime("runtime-invalid")

  const files = expectedFiles
  const paths = {}
  const optionalFiles = new Set(["localErrors", "localErrorSource"])
  for (const [name, file] of Object.entries(files)) {
    // Failure capture and provisional-source enrichment are optional consumers.
    // Their helpers fail open at call sites; their absence must not disable the
    // router, shared ledger matcher, or other required runtime paths.
    if (optionalFiles.has(name) && !existsSync(file)) continue
    let realFile
    try { realFile = realpathSync(file) } catch { return unavailableRuntime(`runtime-incomplete-${name}`) }
    if (!isWithinArtifact(root, realFile)) return unavailableRuntime(`runtime-invalid-${name}-boundary`)
    try {
      if (!existsSync(realFile) || !statSync(realFile).isFile()) {
        return unavailableRuntime(`runtime-incomplete-${name}`)
      }
    } catch { return unavailableRuntime(`runtime-incomplete-${name}`) }
    paths[name] = realFile
  }

  return { kind: artifact.kind, root, reason: null, paths }
}

const RUNTIME_RESOLUTION = resolveRuntimeArtifact()
const HARNESS_ROOT = RUNTIME_RESOLUTION.root
const STOP_GATE_FILE = RUNTIME_RESOLUTION.paths?.stopGate || null
const OBSERVATIONS_FILE = RUNTIME_RESOLUTION.paths?.observations || null
const ROUTER_FILE = RUNTIME_RESOLUTION.paths?.router || null
const LEDGER_MATCHER_FILE = RUNTIME_RESOLUTION.paths?.ledgerMatcher || null
const HARNESS_STATE_FILE = RUNTIME_RESOLUTION.paths?.harnessState || null
const LOCAL_ERRORS_FILE = RUNTIME_RESOLUTION.paths?.localErrors || null
const LOCAL_ERROR_SOURCE_FILE = RUNTIME_RESOLUTION.paths?.localErrorSource || null
let observationsApi
let ledgerMatcherApi
let harnessStateApi
let localErrorsApi
let localErrorSourceApi

function systemOneObservations() {
  if (!OBSERVATIONS_FILE) return null
  if (!observationsApi) {
    try { observationsApi = requireFromPlugin(OBSERVATIONS_FILE) } catch { return null }
  }
  return observationsApi
}

function localErrors() {
  if (!LOCAL_ERRORS_FILE) return null
  if (!localErrorsApi) {
    try { localErrorsApi = requireFromPlugin(LOCAL_ERRORS_FILE) } catch { return null }
  }
  return typeof localErrorsApi?.appendOccurrence === "function" ? localErrorsApi : null
}

function localErrorSource() {
  if (!LOCAL_ERROR_SOURCE_FILE) return null
  if (!localErrorSourceApi) {
    try { localErrorSourceApi = requireFromPlugin(LOCAL_ERROR_SOURCE_FILE) } catch { return null }
  }
  return typeof localErrorSourceApi?.createProvisionalSource === "function" ? localErrorSourceApi : null
}

function ledgerMatcher() {
  if (!LEDGER_MATCHER_FILE || !HARNESS_STATE_FILE) return null
  try {
    ledgerMatcherApi ||= requireFromPlugin(LEDGER_MATCHER_FILE)
    harnessStateApi ||= requireFromPlugin(HARNESS_STATE_FILE)
    if (typeof ledgerMatcherApi.matchLedgerLessons !== "function"
      || typeof ledgerMatcherApi.releaseLedgerMatch !== "function"
      || typeof harnessStateApi.resolveWorkspaceIdentity !== "function"
      || typeof harnessStateApi.getSessionDir !== "function") return null
    return { matcher: ledgerMatcherApi, state: harnessStateApi }
  } catch { return null }
}

function queueLedgerLesson(pending, workspace, sessionID, event) {
  try {
    if (typeof workspace !== "string" || !workspace || typeof sessionID !== "string" || !sessionID) return
    const api = ledgerMatcher()
    if (!api) return
    const context = { workspace_root: workspace, session_id: sessionID, host_id: "opencode" }
    const identity = api.state.resolveWorkspaceIdentity(context)
    if (!identity?.workspaceRoot || !identity.workspaceKey || identity.sessionId !== sessionID) return
    if (identity.workspaceKey !== getWorkspaceKey(workspace)) return
    let provisionalSource
    const sourceApi = localErrorSource()
    if (sourceApi) {
      try {
        provisionalSource = sourceApi.createProvisionalSource({
          env: process.env,
          workspaceRoot: identity.workspaceRoot,
        })
      } catch {
        provisionalSource = undefined
      }
    }
    const result = api.matcher.matchLedgerLessons({
      workspaceRoot: identity.workspaceRoot,
      workspaceIdentity: identity.workspaceKey,
      sessionIdentity: sessionID,
      stateDir: api.state.getSessionDir(identity.workspaceRoot, sessionID, context),
      event,
      ...(provisionalSource ? { provisionalSource } : {}),
    })
    if (!result) return
    const lessons = pending.get(sessionID) || []
    lessons.push({ workspace: identity.workspaceRoot, phase: event.phase, result })
    pending.set(sessionID, lessons)
  } catch { /* ledger context is fail-open */ }
}

function captureOpenCodeFailure(workspace, sessionID, event, command, failureOutput, exitCode) {
  try {
    if (typeof workspace !== "string" || !workspace || typeof sessionID !== "string" || !sessionID) return
    const store = localErrors()
    if (!store) return
    const api = ledgerMatcher()
    let workspaceRoot = workspace
    if (api) {
      const context = { workspace_root: workspace, session_id: sessionID, host_id: "opencode" }
      const identity = api.state.resolveWorkspaceIdentity(context)
      if (!identity?.workspaceRoot || !identity.workspaceKey || identity.sessionId !== sessionID) return
      if (identity.workspaceKey !== getWorkspaceKey(workspace)) return
      workspaceRoot = identity.workspaceRoot
    }
    let matchedLedgerIds = []
    if (typeof api?.matcher?.peekRepoMatches === "function") {
      try {
        matchedLedgerIds = api.matcher.peekRepoMatches({
          workspaceRoot,
          event: {
            phase: "failure",
            tool: "shell",
            command,
            outcome: { failed: true, ...(typeof failureOutput === "string" ? { output: failureOutput } : {}) },
          },
        })
      } catch {
        matchedLedgerIds = []
      }
    }
    const callId = [event?.id, event?.callID, event?.callId, event?.toolCallID, event?.toolCallId]
      .find(value => typeof value === "string" && value.trim())
    store.appendOccurrence({
      workspaceRoot,
      host: "opencode",
      sessionKey: sessionID,
      ...(callId ? { toolUseId: callId } : {}),
      command,
      exitCode: Number.isFinite(exitCode) ? exitCode : null,
      output: typeof failureOutput === "string" ? failureOutput : "",
      matchedLedgerIds,
      destination: "unknown",
    }, { env: process.env })
  } catch { /* capture is write-only, silent, and fail-open */ }
}

function releaseLedgerLessons(lessons) {
  const api = ledgerMatcher()
  if (!api) return lessons
  return lessons.filter(lesson => !api.matcher.releaseLedgerMatch(lesson.result))
}

// OpenCode's host process is a compiled Bun binary, so process.execPath is the
// opencode executable. That binary cannot run a Node .js script - it treats the
// script path as a project directory (ENOTDIR) - so a non-Node host must run
// Harness scripts with `node` from PATH. Under Node the checked-in runtime is
// used as before; a Node that cannot be found stays fail-open, because the
// spawn error yields no injection and blocks no turn.
function harnessRuntime() {
  return process.versions.bun ? "node" : process.execPath
}

function runKernelRouter(payload, signal, unavailable) {
  if (signal?.aborted) return Promise.resolve(null)
  if (!ROUTER_FILE) {
    unavailable(RUNTIME_RESOLUTION.reason || "runtime-missing")
    return Promise.resolve(null)
  }
  return new Promise(resolveOutput => {
    let stdout = ""
    let child, timeout, termination, failureReason, timedOut = false, settled = false
    const terminate = () => {
      if (!termination && child) termination = terminateVerificationChild(child)
    }
    const finish = async code => {
      if (settled) return
      settled = true
      clearTimeout(timeout)
      signal?.removeEventListener("abort", terminate)
      if (termination) await termination
      if (signal?.aborted || timedOut) {
        resolveOutput(null)
        return
      }
      if (failureReason || code !== 0) {
        unavailable(failureReason || "runtime-failed")
        resolveOutput(null)
        return
      }
      resolveOutput(stdout.trim())
    }
    try {
      child = spawn(harnessRuntime(), [ROUTER_FILE], {
        cwd: payload.cwd || HARNESS_ROOT,
        env: { ...process.env, HARNESS_OPENCODE_WORKFLOW_TOOL: payload.workflowTool ? "1" : "0" },
        detached: process.platform !== "win32",
        stdio: ["pipe", "pipe", "ignore"],
        windowsHide: true,
      })
    } catch {
      unavailable("spawn-failed")
      resolveOutput(null)
      return
    }
    child.stdout.on("data", chunk => { stdout += chunk })
    child.stdin.on("error", () => { failureReason ||= "runtime-failed"; terminate() })
    child.once("error", () => {
      failureReason = child.pid ? "runtime-failed" : "spawn-failed"
      if (!child.pid) void finish(null)
      else terminate()
    })
    child.once("close", code => { void finish(code) })
    signal?.addEventListener("abort", terminate, { once: true })
    if (signal?.aborted) terminate()
    timeout = setTimeout(() => { timedOut = true; terminate() }, 5000)
    try { child.stdin.end(JSON.stringify(payload)) } catch { failureReason ||= "runtime-failed"; terminate() }
  })
}

const contextRole = message => message?.info?.role || message?.info?.type || message?.role || message?.type
const contextMessageID = message => message?.info?.id ?? message?.id

function assistantTextForCurrentTurn(messages, userMessageID) {
  const items = Array.isArray(messages) ? messages : Array.isArray(messages?.data) ? messages.data : []
  let lastUser = userMessageID
    ? items.findIndex(message => contextMessageID(message) === userMessageID && contextRole(message) === "user")
    : -1
  if (!userMessageID) {
    for (let i = items.length - 1; i >= 0; i--) {
      if (contextRole(items[i]) === "user") { lastUser = i; break }
    }
  }
  if (lastUser < 0) return null
  const nextUser = items.findIndex((message, i) => i > lastUser && contextRole(message) === "user")
  for (let i = (nextUser === -1 ? items.length : nextUser) - 1; i > lastUser; i--) {
    const message = items[i]
    if (contextRole(message) !== "assistant") continue
    const parts = Array.isArray(message.parts) ? message.parts : Array.isArray(message.content) ? message.content : []
    const text = parts
      .filter(part => part?.type === "text" && typeof part.text === "string")
      .map(part => part.text).join("")
    if (text) return text
  }
  return null
}

function observeOpenCodeTool(event, workspace) {
  try {
    const observations = systemOneObservations()
    if (!observations || !observations.enabled() || !event?.sessionID) return
    const args = isRecord(event.input) ? event.input : {}
    const names = { edit: "Edit", write: "Write", apply_patch: "apply_patch", bash: "shell", shell: "shell", skill: "Skill", read: "Read", task: "Task" }
    const toolInput = {
      ...args,
      file_path: args.filePath || args.file_path || args.path,
      command: args.command || args.cmd,
      skill: args.skill || args.name,
    }
    const failed = event.status === "error" || Boolean(event.error)
    observations.handle({
      hook_event_name: failed ? "PostToolUseFailure" : "PostToolUse",
      host: "opencode",
      session_id: event.sessionID,
      cwd: workspace,
      tool_name: names[String(event.tool || "").toLowerCase()] || event.tool,
      tool_input: toolInput,
      tool_response: event.result,
      error: failed,
    })
  } catch { /* turn observation is always fail-open */ }
}

function finishPromptObservation(sessionID, prompt, lastMessage = null) {
  if (!prompt?.observing) return
  // The collector has one pending observation per session. Close this prompt
  // before admitting its replacement, and invalidate any outstanding read.
  prompt.observing = false
  try {
    systemOneObservations().handle({
      hook_event_name: "Stop",
      host: "opencode",
      session_id: sessionID,
      ...(prompt.messageID ? { turn_id: prompt.messageID } : {}),
      cwd: prompt.workspace,
      ...(lastMessage === null ? {} : { last_assistant_message: lastMessage }),
    })
  } catch { /* turn observation is always fail-open */ }
}

async function observeOpenCodeCompletion(sessionID, ctx, prompt, signal) {
  if (!prompt.observing || signal.aborted) return
  const context = await awaitAbortableHostRead(() => ctx.session.context({ sessionID }), signal)
  if (context.status === "aborted" || signal.aborted || !prompt.observing) return
  const lastMessage = context.status === "resolved"
    ? assistantTextForCurrentTurn(context.value, prompt.messageID)
    : null
  finishPromptObservation(sessionID, prompt, lastMessage)
}

function awaitAbortableHostRead(read, signal) {
  return new Promise(resolveRead => {
    let settled = false
    const finish = result => {
      if (settled) return
      settled = true
      signal.removeEventListener("abort", onAbort)
      resolveRead(result)
    }
    const onAbort = () => finish({ status: "aborted" })
    if (signal.aborted) {
      onAbort()
      return
    }
    signal.addEventListener("abort", onAbort, { once: true })
    if (signal.aborted) {
      onAbort()
      return
    }
    let raw
    try { raw = read() } catch (error) {
      finish({ status: "rejected", error })
      return
    }
    Promise.resolve(raw).then(
      value => finish({ status: "resolved", value }),
      error => finish({ status: "rejected", error }),
    )
  })
}

// Global state root, matching the Node-side resolver at
// scripts/lib/workspace.js#getStateHome (same env var precedence) - this
// plugin can't require that CJS module (opencode loads a single self-
// contained ESM file, see the header comment above), so the derivation is
// duplicated here, algorithm-for-algorithm, so the two stay physically
// compatible if a workspace is ever inspected from both sides.
function getStateHome() {
  return process.env.HARNESS_STATE_HOME || join(homedir(), ".agents", "harness-everything")
}

// Keys state per real workspace (`directory`, which opencode itself resolves
// - never a cwd walk) instead of one flat dir shared by every project on the
// machine. The pre-fix `~/.harness-state` had no such key at all, so plugin
// state from one OpenCode project could affect another (issue #42 item #4).
function getWorkspaceKey(directory) {
  let real = resolve(directory)
  try { real = realpathSync(real) } catch { /* directory may not exist yet */ }
  const slug = basename(real).toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "") || "workspace"
  const hashInput = process.platform === "win32" ? real.toLowerCase() : real
  const hash = createHash("sha1").update(hashInput).digest("hex").slice(0, 12)
  return `${slug}-${hash}`
}

// Move the pre-#42 flat plugin state into the first workspace that claims it.
// Keep conflicting or unsupported entries in place so a later run can retry.
function migrateLegacyFlatState(stateDir) {
  const legacyDir = join(homedir(), ".harness-state")
  if (!existsSync(legacyDir)) return
  try {
    mkdirSync(stateDir, { recursive: true })
    let conflict = false
    for (const entry of readdirSync(legacyDir, { withFileTypes: true })) {
      if (!entry.isFile()) {
        conflict = true
        continue
      }
      const source = join(legacyDir, entry.name)
      const destination = join(stateDir, entry.name)
      if (!existsSync(destination)) writeFileSync(destination, readFileSync(source))
      else if (!readFileSync(source).equals(readFileSync(destination))) conflict = true
    }
    if (!conflict) rmSync(legacyDir, { recursive: true, force: true })
  } catch {
    // Best effort: leave the legacy source available for recovery.
  }
}

function getStateDir(directory) {
  return join(getStateHome(), "workspaces", getWorkspaceKey(directory))
}

function getStateRoot(directory) {
  return join(getStateDir(directory), "state")
}

function getSessionKey(sessionID) {
  const id = String(sessionID || "default")
  const windowsReserved = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i
  if (
    /^[A-Za-z0-9._-]+$/.test(id) &&
    id !== "." &&
    id !== ".." &&
    id === id.trim() &&
    !/[. ]$/.test(id) &&
    !windowsReserved.test(id)
  ) return id
  return `session-${createHash("sha1").update(id).digest("hex").slice(0, 12)}`
}

function isWithin(parent, candidate) {
  const relativePath = relative(resolve(parent), resolve(candidate))
  return relativePath === "" || (
    relativePath !== ".." &&
    !relativePath.startsWith(`..${process.platform === "win32" ? "\\" : "/"}`) &&
    !isAbsolute(relativePath)
  )
}

function getSessionDir(directory, sessionID) {
  const sessionsRoot = resolve(join(getStateRoot(directory), "sessions"))
  const candidate = resolve(sessionsRoot, getSessionKey(sessionID))
  if (!isWithin(sessionsRoot, candidate) || candidate === sessionsRoot) {
    const fallback = `session-${createHash("sha1").update(String(sessionID || "default")).digest("hex").slice(0, 12)}`
    return join(sessionsRoot, fallback)
  }
  return candidate
}

function loadJSON(file, fallback) {
  try {
    if (existsSync(file)) return JSON.parse(readFileSync(file, "utf8"))
  } catch {
    // fall through to default
  }
  return fallback
}

function saveJSON(file, data) {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, JSON.stringify(data, null, 2))
}

function defaultEditState() {
  return {
    lastEditTime: null,
    verificationPending: false,
    editsSinceVerification: 0,
    editRevision: 0,
    followUpPending: false,
    followUpDeliveryPending: false,
    followUpMessage: null,
    lastFollowUpError: null,
    sessionStart: Date.now(),
  }
}

function normalizeEditState(state) {
  return { ...defaultEditState(), ...(state || {}) }
}

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

function defaultCompliance() {
  return {
    sessionStart: Date.now(),
    totalEdits: 0,
    verifiedEdits: 0,
  }
}

function getAvailableScripts(cwd) {
  const pkgPath = join(cwd, "package.json")
  if (!existsSync(pkgPath)) return {}
  try {
    return JSON.parse(readFileSync(pkgPath, "utf8")).scripts || {}
  } catch {
    return {}
  }
}

// Verification budget for the npm scripts run on session.idle. The Harness
// self-regression suite needs ~2 minutes on a laptop, so the original 60s cap
// killed healthy runs and reported them as failures. One wall-clock budget
// covers the sequence. Output is consumed as it arrives and only bounded
// excerpts remain in memory. The manual verification CLI remains separate.
const VERIFY_TIMEOUT_ENV = "HARNESS_VERIFY_TIMEOUT_MS"
const DEFAULT_VERIFY_TIMEOUT_MS = 600000
const VERIFY_OUTPUT_LIMIT = 2000
const VERIFY_KILL_GRACE_MS = 150

function verifyTimeoutMs() {
  const raw = Number(process.env[VERIFY_TIMEOUT_ENV])
  return Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_VERIFY_TIMEOUT_MS
}

// Keep bounded diagnostic excerpts while consuming the complete streams.
function createVerificationCapture() {
  let head = "", tail = "", length = 0, bytes = 0
  return {
    write(chunk) {
      const text = String(chunk)
      bytes += Buffer.byteLength(text)
      length += text.length
      if (head.length < VERIFY_OUTPUT_LIMIT) head += text.slice(0, VERIFY_OUTPUT_LIMIT - head.length)
      tail = (tail + text).slice(-VERIFY_OUTPUT_LIMIT)
    },
    excerpt(limit) {
      if (length <= limit) return head.slice(0, length)
      const half = Math.floor(limit / 2)
      return `${head.slice(0, half)}\n... [${length - half * 2} chars omitted] ...\n${tail.slice(-half)}`
    },
    get bytes() { return bytes },
  }
}

// Kill the whole shell/npm/script group, including children which inherited
// the output pipes. On POSIX the grace timer still kills the group after the
// shell exits; otherwise a SIGTERM-ignoring grandchild could survive it.
async function terminateVerificationChild(child) {
  if (!child || !child.pid) return
  if (process.platform === "win32") {
    await new Promise(resolveKill => {
      try {
        const killer = spawn("taskkill", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" })
        killer.once("error", () => { try { child.kill("SIGKILL") } catch {} resolveKill() })
        killer.once("close", resolveKill)
      } catch { try { child.kill("SIGKILL") } catch {} resolveKill() }
    })
    return
  }
  try { process.kill(-child.pid, "SIGTERM") } catch { /* group already exited */ }
  await new Promise(resolveKill => setTimeout(resolveKill, VERIFY_KILL_GRACE_MS))
  try { process.kill(-child.pid, "SIGKILL") } catch { /* group already exited */ }
}

function runVerificationCommand(cwd, command, remainingMs, signal, onProgress) {
  return new Promise(resolveCommand => {
    const stdout = createVerificationCapture(), stderr = createVerificationCapture()
    let child, spawnError = null, termination = null, timedOut = false, cancelled = false
    let timer, progressTimer
    const terminate = reason => {
      if (termination) return
      timedOut = reason === "timeout"
      cancelled = reason === "cancelled"
      termination = terminateVerificationChild(child)
    }
    const abort = () => terminate("cancelled")
    const finish = async (exitCode, childSignal) => {
      clearTimeout(timer)
      clearInterval(progressTimer)
      signal?.removeEventListener("abort", abort)
      if (termination) await termination
      const both = stdout.bytes > 0 && stderr.bytes > 0
      const errorOutput = both
        ? `stdout:\n${stdout.excerpt(VERIFY_OUTPUT_LIMIT/2)}\nstderr:\n${stderr.excerpt(VERIFY_OUTPUT_LIMIT/2)}`
        : (stdout.bytes ? stdout : stderr).excerpt(VERIFY_OUTPUT_LIMIT)
      const outcome = timedOut ? "timeout"
        : cancelled || spawnError || childSignal || !Number.isInteger(exitCode) ? "execution_error"
          : exitCode === 0 ? "pass" : "test_failure"
      const result = { command, success: outcome === "pass", outcome, exitCode: spawnError ? null : exitCode, signal: childSignal || null, timedOut }
      if (outcome !== "pass") {
        if (timedOut) result.error = `timed out after the total verification budget (set ${VERIFY_TIMEOUT_ENV} to raise it); last output: ${errorOutput}`
        else if (outcome === "execution_error") result.error = `could not run to completion (execution error: ${cancelled ? "cancelled" : spawnError?.code || (childSignal ? `signal ${childSignal}` : "no exit status")}); output: ${errorOutput || spawnError?.message || "(none)"}`
        else result.error = errorOutput || `command exited ${exitCode}`
      }
      resolveCommand(result)
    }
    if (signal?.aborted) {
      cancelled = true
      void finish(null, null)
      return
    }
    try {
      child = spawn(command, { cwd, shell: true, detached: process.platform !== "win32", windowsHide: true, stdio: ["ignore", "pipe", "pipe"] })
    } catch (error) {
      spawnError = error
      void finish(null, null)
      return
    }
    child.stdout.setEncoding("utf8")
    child.stderr.setEncoding("utf8")
    child.stdout.on("data", chunk => stdout.write(chunk))
    child.stderr.on("data", chunk => stderr.write(chunk))
    for (const stream of [child.stdout, child.stderr]) stream.once("error", error => {
      spawnError = error
      terminate("stream-error")
    })
    child.once("error", error => { spawnError = error })
    child.once("exit", (_code, signalName) => {
      if (signalName && !termination) terminate("external")
    })
    child.once("close", (code, signalName) => { void finish(code, signalName) })
    signal?.addEventListener("abort", abort, { once: true })
    timer = setTimeout(() => terminate("timeout"), Math.max(1, remainingMs))
    if (onProgress) progressTimer = setInterval(() => {
      try { onProgress({ command, outputBytes: stdout.bytes + stderr.bytes }) } catch { /* logging cannot alter a verdict */ }
    }, 15000)
  })
}

async function runVerification(cwd, { signal, onProgress } = {}) {
  const scripts = getAvailableScripts(cwd)
  const commands = ["test", "lint", "build"].filter(script => scripts[script])
    .map(script => script === "test" ? "npm test" : `npm run ${script}`)
  if (commands.length === 0) return { allPassed: true, skipped: true, results: [] }
  const deadline = Date.now() + verifyTimeoutMs()
  const results = []
  for (const command of commands) {
    if (signal?.aborted) break
    const remainingMs = deadline - Date.now()
    if (remainingMs <= 0) {
      results.push({ command, success: false, outcome: "timeout", exitCode: null, signal: null, timedOut: true,
        error: `timed out after the total verification budget (set ${VERIFY_TIMEOUT_ENV} to raise it); command not started` })
      break
    }
    const result = await runVerificationCommand(cwd, command, remainingMs, signal, onProgress)
    results.push(result)
    if (result.outcome === "timeout") break
  }
  return { allPassed: !signal?.aborted && results.every(result => result.success), skipped: false, results }
}

function recordCompliance(complianceFile, mutate) {
  const compliance = loadJSON(complianceFile, defaultCompliance())
  mutate(compliance)
  saveJSON(complianceFile, compliance)
}

const TELEMETRY_SCHEMA_VERSION = 1
const TELEMETRY_EVENT_TYPES = new Set(["skill.invoke", "skill.loaded", "skill.complete", "tool.observed"])

function telemetryEnabled() {
  const value = String(process.env.HARNESS_TELEMETRY || "local").toLowerCase()
  return !["0", "false", "off", "disabled", "none"].includes(value)
}

function telemetryLocalId(prefix, value) {
  const text = String(value || "").trim()
  if (!text) return null
  return `${prefix}-${createHash("sha256").update(text).digest("hex").slice(0, 16)}`
}

function telemetrySkillName(value) {
  const text = String(value || "").trim()
  return /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(text) ? text.toLowerCase() : null
}

function telemetryToolName(value) {
  const text = String(value || "").trim()
  return /^[A-Za-z0-9][A-Za-z0-9._:-]{0,95}$/.test(text) ? text : null
}

function telemetrySkillVersion(workspace, skillName) {
  if (!skillName) return null
  const candidates = [
    join(workspace, ".claude", "skills", skillName, "SKILL.md"),
    join(workspace, ".agents", "skills", skillName, "SKILL.md"),
  ]
  for (const file of candidates) {
    try {
      const source = readFileSync(file, "utf8")
      const metadata = source.match(/metadata:\s*[\s\S]{0,300}?version:\s*["']?([^\s"'\n]+)["']?/i)
      if (metadata) return metadata[1].slice(0, 40)
    } catch {}
  }
  return null
}

function appendTelemetry(workspace, input) {
  try {
    if (!telemetryEnabled()) return false
    if (!TELEMETRY_EVENT_TYPES.has(input.event)) return false
    const file = join(getStateRoot(workspace), "telemetry", "events.jsonl")
    mkdirSync(dirname(file), { recursive: true })
    appendFileSync(file, JSON.stringify({
      schemaVersion: TELEMETRY_SCHEMA_VERSION,
      eventId: randomUUID(),
      event: input.event,
      host: "opencode",
      observedAt: new Date().toISOString(),
      sessionId: telemetryLocalId("session", input.sessionID || "default"),
      turnId: telemetryLocalId("turn", input.turnID),
      agentId: telemetryLocalId("agent", input.agentID),
      invocationId: input.invocationId || null,
      skillName: input.skillName || null,
      skillVersion: input.skillVersion || null,
      toolName: input.toolName || null,
      status: ["unknown", "success", "failure", "aborted"].includes(input.status) ? input.status : "unknown",
      retryCount: Number.isInteger(input.retryCount) && input.retryCount >= 0 ? input.retryCount : 0,
      timing: {
        skillLoadDurationMs: Number.isFinite(input.skillLoadDurationMs) ? input.skillLoadDurationMs : null,
        activeWindowMs: Number.isFinite(input.activeWindowMs) ? input.activeWindowMs : null,
        attributedToolDurationMs: Number.isFinite(input.attributedToolDurationMs) ? input.attributedToolDurationMs : null,
      },
      reasonCodes: [...new Set((input.reasonCodes || []).map(value => String(value).slice(0, 80)).filter(Boolean))].slice(0, 16),
    }) + "\n", "utf8")
    return true
  } catch {
    return false
  }
}

const createEnforcement = async ({ client, directory, signal }) => {
  // State is resolved per real workspace and per opencode session. The CJS
  // hooks use the same workspaces/<key>/state/sessions/<id> contract, while
  // the old flat plugin state is intentionally left untouched because it is
  // impossible to attribute safely to one workspace or session.
  const workspace = resolve(directory || process.cwd())
  migrateLegacyFlatState(getStateDir(workspace))
  const activeVerifications = new Map()
  signal?.addEventListener("abort", () => {
    for (const controller of activeVerifications.values()) controller.abort()
  }, { once: true })
  const telemetryToolStarts = new Map()
  const telemetryPendingSkills = new Map()
  const telemetryActiveSkills = new Map()

  function telemetryCallId(input) {
    const direct = input && (input.callID || input.callId || input.toolCallID || input.toolCallId)
    if (direct) return telemetryLocalId("call", direct)
    return `fifo:${String(input && input.sessionID || "default")}:${String(input && input.tool || "unknown")}`
  }

  function telemetryBefore(input) {
    try {
      if (!telemetryEnabled()) return
      const key = telemetryCallId(input)
      const queue = telemetryToolStarts.get(key) || []
      queue.push(Date.now())
      telemetryToolStarts.set(key, queue)

      if (input.tool !== "skill") return
      const skillName = telemetrySkillName(input.args && (input.args.skill || input.args.name || input.args.skillName))
      if (!skillName) return
      const invocationId = randomUUID()
      const pending = telemetryPendingSkills.get(key) || []
      pending.push({
        invocationId,
        skillName,
        skillVersion: telemetrySkillVersion(workspace, skillName),
        startedAt: Date.now(),
        sessionID: input.sessionID,
      })
      telemetryPendingSkills.set(key, pending)
      appendTelemetry(workspace, {
        event: "skill.invoke",
        sessionID: input.sessionID,
        agentID: input.agentID,
        invocationId,
        skillName,
        skillVersion: pending[pending.length - 1].skillVersion,
        status: "unknown",
        reasonCodes: ["opencode-skill-tool-before"],
      })
    } catch {}
  }

  function telemetryAfter(input) {
    try {
      if (!telemetryEnabled()) return
      const key = telemetryCallId(input)
      const starts = telemetryToolStarts.get(key) || []
      const startedAt = starts.shift()
      if (starts.length) telemetryToolStarts.set(key, starts)
      else telemetryToolStarts.delete(key)
      const duration = Number.isFinite(startedAt) ? Math.max(0, Date.now() - startedAt) : null

      if (input.tool === "skill") {
        const pending = telemetryPendingSkills.get(key) || []
        const load = pending.shift()
        if (pending.length) telemetryPendingSkills.set(key, pending)
        else telemetryPendingSkills.delete(key)
        if (load) {
          const activeKey = String(load.sessionID || "default")
          const active = telemetryActiveSkills.get(activeKey) || new Map()
          active.set(load.invocationId, {
            ...load,
            loadedAt: Date.now(),
            skillLoadDurationMs: duration,
            attributedToolDurationMs: 0,
            attributedToolCount: 0,
          })
          telemetryActiveSkills.set(activeKey, active)
          appendTelemetry(workspace, {
            event: "skill.loaded",
            sessionID: load.sessionID,
            invocationId: load.invocationId,
            skillName: load.skillName,
            skillVersion: load.skillVersion,
            status: "unknown",
            skillLoadDurationMs: duration,
            reasonCodes: ["opencode-after-no-normalized-status"],
          })
        }
        return
      }

      const active = telemetryActiveSkills.get(String(input.sessionID || "default"))
      if (!active || active.size === 0) return
      for (const entry of active.values()) {
        if (Number.isFinite(duration)) {
          entry.attributedToolDurationMs += duration
          entry.attributedToolCount++
        }
        appendTelemetry(workspace, {
          event: "tool.observed",
          sessionID: input.sessionID,
          agentID: input.agentID,
          invocationId: entry.invocationId,
          skillName: entry.skillName,
          skillVersion: entry.skillVersion,
          toolName: telemetryToolName(input.tool),
          status: "unknown",
          attributedToolDurationMs: duration,
          reasonCodes: [
            Number.isFinite(duration) ? "opencode-adapter-duration" : "tool-duration-unavailable",
            "skill-active-window-overlap",
          ],
        })
      }
    } catch {}
  }

  function telemetryCloseSession(sessionID, status = "unknown", reasonCode = "opencode-session-idle") {
    try {
      const key = String(sessionID || "default")
      const active = telemetryActiveSkills.get(key)
      if (!active) return
      const stoppedAt = Date.now()
      for (const entry of active.values()) {
        appendTelemetry(workspace, {
          event: "skill.complete",
          sessionID,
          invocationId: entry.invocationId,
          skillName: entry.skillName,
          skillVersion: entry.skillVersion,
          status,
          skillLoadDurationMs: entry.skillLoadDurationMs,
          activeWindowMs: Math.max(0, stoppedAt - entry.loadedAt),
          attributedToolDurationMs: entry.attributedToolCount ? entry.attributedToolDurationMs : null,
          reasonCodes: [reasonCode],
        })
      }
      telemetryActiveSkills.delete(key)
    } catch {}
  }

  function pathsFor(sessionID) {
    const stateDir = getSessionDir(workspace, sessionID)
    return {
      stateDir,
      editStateFile: join(stateDir, "edit-state.json"),
      complianceFile: join(stateDir, "compliance.json"),
    }
  }

  function resetSession(sessionID) {
    const activeKey = sessionID || "default"
    const controller = activeVerifications.get(activeKey)
    if (controller) {
      controller.reset = true
      controller.abort()
    }
    activeVerifications.delete(activeKey)
    const { stateDir } = pathsFor(sessionID)
    const sessionsRoot = resolve(join(getStateRoot(workspace), "sessions"))
    if (!isWithin(sessionsRoot, stateDir) || resolve(stateDir) === sessionsRoot) return
    try { rmSync(stateDir, { recursive: true, force: true }) } catch { /* fail open */ }
  }

  return {
    "tool.execute.before": async input => {
      telemetryBefore(input)
    },

    "tool.execute.after": async input => {
      telemetryAfter(input)
      if (!EDIT_TOOLS.has(input.tool)) return
      const { editStateFile, complianceFile } = pathsFor(input.sessionID)

      const state = normalizeEditState(loadJSON(editStateFile, defaultEditState()))
      activeVerifications.get(input.sessionID || "default")?.abort()
      state.lastEditTime = Date.now()
      state.verificationPending = true
      state.followUpPending = false
      state.followUpDeliveryPending = false
      state.followUpMessage = null
      state.lastFollowUpError = null
      state.editsSinceVerification++
      state.editRevision = (Number.isSafeInteger(state.editRevision) ? state.editRevision : 0) + 1
      saveJSON(editStateFile, state)
      recordCompliance(complianceFile, (c) => c.totalEdits++)
    },

    event: async ({ event }) => {
      const properties = event && event.properties
      const sessionID = properties && (properties.sessionID || (properties.info && properties.info.id))
      if (event.type === "session.created") {
        telemetryCloseSession(sessionID, "aborted", "opencode-session-recreated")
        resetSession(sessionID)
        return
      }
      if (event.type === "session.deleted") {
        telemetryCloseSession(sessionID, "aborted", "opencode-session-deleted")
        resetSession(sessionID)
        return
      }
      if (event.type !== "session.idle") return
      if (signal?.aborted) return
      telemetryCloseSession(sessionID, "unknown", "opencode-session-idle")
      const activeSession = sessionID || "default"
      const previous = activeVerifications.get(activeSession)
      if (previous) {
        if (!previous.signal.aborted) return
        // An edit has cancelled the old run, but its process group may still
        // be closing. Keep this idle and verify the new revision once reaped.
        await previous.finished
        if (signal?.aborted || previous.reset || activeVerifications.has(activeSession)) return
      }
      const controller = new AbortController()
      let finishVerification
      controller.finished = new Promise(resolveFinished => { finishVerification = resolveFinished })
      activeVerifications.set(activeSession, controller)
      try {
        const { editStateFile, complianceFile } = pathsFor(activeSession)

        const state = normalizeEditState(loadJSON(editStateFile, defaultEditState()))
        if (state.followUpPending) return

        if (state.followUpDeliveryPending && state.followUpMessage) {
          try {
            await client.session.prompt({
              path: { id: activeSession },
              body: { parts: [{ type: "text", text: state.followUpMessage }] },
            })
            if (controller.signal.aborted) return
            state.followUpPending = true
            state.followUpDeliveryPending = false
            state.followUpMessage = null
            state.lastFollowUpError = null
            saveJSON(editStateFile, state)
          } catch (error) {
            if (controller.signal.aborted) return
            state.lastFollowUpError = String(error && (error.message || error)).slice(0, 300)
            saveJSON(editStateFile, state)
          }
          return
        }

        if (!state.verificationPending || state.editsSinceVerification === 0) return

        const revision = state.editRevision
        const { allPassed, skipped, results } = await runVerification(workspace, {
          signal: controller.signal,
          onProgress: ({ command, outputBytes }) => console.info(`Harness: ${command} still running (${outputBytes} output bytes; shared verification budget).`),
        })
        // An edit or reset during await invalidates this snapshot. It must not
        // clear newer edits, issue a stale follow-up, or resurrect deleted state.
        if (controller.signal.aborted || activeVerifications.get(activeSession) !== controller) return
        const latest = normalizeEditState(loadJSON(editStateFile, defaultEditState()))
        if (latest.editRevision !== revision) return

        if (skipped || allPassed) {
          state.verificationPending = false
          state.followUpPending = false
          state.editsSinceVerification = 0
          saveJSON(editStateFile, state)
          recordCompliance(complianceFile, (c) => c.verifiedEdits++)
          return
        }

        const failing = results.filter((r) => !r.success)
        const confirmed = failing.find((r) => r.outcome === "test_failure")
        const primary = confirmed || failing[0]
        state.followUpPending = true
        saveJSON(editStateFile, state)

        let text
        if (!confirmed) {
          // Timeout or execution error: no check produced a verdict.
          const detail =
            primary.outcome === "timeout"
              ? `timed out (budget ${Math.round(verifyTimeoutMs() / 1000)}s; set ${VERIFY_TIMEOUT_ENV} to raise it)`
              : "could not run to completion (execution error, not a confirmed test failure)"
          text =
            `Harness: verification did not complete - "${primary.command}" ${detail}. ` +
            `Diagnostics: ${primary.error || "(no output captured)"}. ` +
            `Fix the cause (or raise the budget) and verify again; a new edit re-runs verification.`
        } else {
          text =
            `Harness: verification failed - "${confirmed.command}" - ${confirmed.error || "(no output captured)"}. ` +
            `Review the result, address the cause, and verify again.`
        }

        try {
          await client.session.prompt({ path: { id: activeSession }, body: { parts: [{ type: "text", text }] } })
        } catch (error) {
          if (controller.signal.aborted) return
          // A failed delivery is retryable on the next idle event, but the
          // saved message means retrying does not run verification again.
          const failedState = normalizeEditState(loadJSON(editStateFile, defaultEditState()))
          failedState.followUpPending = false
          failedState.followUpDeliveryPending = true
          failedState.followUpMessage = text
          failedState.lastFollowUpError = String(error && (error.message || error)).slice(0, 300)
          saveJSON(editStateFile, failedState)
        }
      } finally {
        try {
          if (!controller.signal.aborted && STOP_GATE_FILE) {
            requireFromPlugin(STOP_GATE_FILE).decide({ session_id: activeSession, cwd: workspace, host_id: "opencode" })
          }
        } catch { /* the optional Stop consumer must never block OpenCode idle */ }
        if (activeVerifications.get(activeSession) === controller) activeVerifications.delete(activeSession)
        finishVerification()
      }
    },
  }
}

// ---------------------------------------------------------------------------
// OpenCode 2.x entrypoint.
//
// OpenCode 2 changed the plugin contract: a plugin default-exports
// { id, setup(ctx) } and registers hooks through domains (ctx.tool.hook,
// ctx.event.subscribe, ctx.session.*) instead of returning a hooks object from
// a named factory. A named-export-only module fails to load with
// "Plugin must export a default definition with an id and an effect or setup
// function" (SchemaError at ["default"]) - this is what tripped the global
// install on this machine's OpenCode 2.1.3.
//
// The private `createEnforcement` factory above keeps an internal hooks-object
// shape; this default export adapts it to the V2 hooks. OpenCode 1.x is not
// supported. Tool hook events are verified
// OpenCode 2.1.3 shapes: execute.before is {tool, sessionID, agent, messageID,
// id, input} with `input` carrying the tool args; execute.after adds
// {status, result | error}.
export default {
  id: "harness.enforcement",
  async setup(ctx) {
    const events = new AbortController()
    let workflowToolRegistration = null
    let workflowToolRegistered = false
    const promptRoutes = new Map()
    const observationExecutions = new Map()
    const sessionBindings = new Map()
    const sessionOwners = new Map()
    const pendingLedgerLessons = new Map()
    const ledgerReleaseRetry = new Set()
    const invalidatedSessions = new Set()
    const enforcementByWorkspace = new Map()
    const pendingEvents = new Set()
    const trackPending = work => {
      const pending = Promise.resolve().then(work)
      pendingEvents.add(pending)
      pending.then(() => pendingEvents.delete(pending), () => pendingEvents.delete(pending))
      return pending
    }
    const retryLedgerReleases = () => {
      for (const lesson of ledgerReleaseRetry) {
        if (releaseLedgerLessons([lesson]).length === 0) ledgerReleaseRetry.delete(lesson)
      }
    }
    const releaseSessionLedger = sessionID => {
      const lessons = pendingLedgerLessons.get(sessionID) || []
      pendingLedgerLessons.delete(sessionID)
      for (const lesson of releaseLedgerLessons(lessons)) ledgerReleaseRetry.add(lesson)
      retryLedgerReleases()
    }
    const releaseAllLedger = () => {
      for (const sessionID of pendingLedgerLessons.keys()) releaseSessionLedger(sessionID)
      retryLedgerReleases()
    }
    events.signal.addEventListener("abort", releaseAllLedger, { once: true })
    let unresolvedIdentityCount = 0
    const routerUnavailableCounts = new Map()
    const degradedReasons = new Map()
    const degradedNoticeSessions = new Set()

    const routerUnavailable = (reason, sessionID) => {
      const count = (routerUnavailableCounts.get(reason) || 0) + 1
      routerUnavailableCounts.set(reason, count)
      if (typeof sessionID === "string" && sessionID) degradedReasons.set(sessionID, reason)
      try { console.warn(`[Harness] OpenCode router-unavailable (${reason}; count=${count})`) } catch {}
    }
    const unresolvedIdentity = reason => {
      unresolvedIdentityCount++
      try { console.warn(`[Harness] OpenCode session workspace unresolved (${reason}; count=${unresolvedIdentityCount}); workspace-dependent handling skipped.`) } catch {}
    }
    const resolveSessionWorkspace = sessionID => new Promise(resolveIdentity => {
      if (events.signal.aborted) {
        resolveIdentity({ reason: "plugin-disposed" })
        return
      }
      let settled = false
      let timer
      const onAbort = () => finish({ reason: "plugin-disposed" })
      const finish = result => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        events.signal.removeEventListener("abort", onAbort)
        resolveIdentity(result)
      }
      timer = setTimeout(() => finish({ reason: "session-lookup-timeout" }), SESSION_LOOKUP_TIMEOUT_MS)
      events.signal.addEventListener("abort", onAbort, { once: true })
      if (events.signal.aborted) {
        onAbort()
        return
      }
      if (typeof ctx.session?.get !== "function") {
        finish({ reason: "session-lookup-unavailable" })
        return
      }
      let lookup
      try { lookup = ctx.session.get({ sessionID }) } catch {
        finish({ reason: "session-lookup-failed" })
        return
      }
      Promise.resolve(lookup).then(session => {
        const directory = session?.location?.directory
        if (typeof directory !== "string" || !directory.trim()) {
          finish({ reason: "session-directory-unavailable" })
        } else if (!isAbsolute(directory)) {
          finish({ reason: "session-directory-invalid" })
        } else {
          finish({ workspace: resolve(directory) })
        }
      }, () => finish({ reason: "session-lookup-failed" }))
    })
    const enforcementFor = workspace => {
      if (events.signal.aborted) return Promise.resolve(null)
      if (!enforcementByWorkspace.has(workspace)) {
        enforcementByWorkspace.set(workspace, createEnforcement({
          signal: events.signal,
          client: {
            session: {
              // The private core calls client.session.prompt({path, body}) twice;
              // map it onto the V2 session API instead of duplicating the code.
              prompt: ({ path, body }) =>
                ctx.session.prompt({
                  sessionID: path && path.id,
                  text: (body && body.parts || []).map((part) => part && part.text || "").join(""),
                }),
            },
          },
          directory: workspace,
        }))
      }
      return enforcementByWorkspace.get(workspace)
    }
    const bindSessionWorkspace = (sessionID, workspace, hooks) => {
      const owners = sessionOwners.get(sessionID) || new Set()
      let binding = [...owners].find(owner => owner.workspace === workspace)
      if (!binding) {
        binding = { workspace, hooks }
        owners.add(binding)
        sessionOwners.set(sessionID, owners)
      }
      sessionBindings.set(sessionID, binding)
      return binding
    }
    const bindingForSession = async sessionID => {
      if (events.signal.aborted || typeof sessionID !== "string" || !sessionID) return null
      if (invalidatedSessions.has(sessionID)) return null
      const prompt = promptRoutes.get(sessionID)
      if (prompt && prompt.status !== "resolved") return null
      const existing = sessionBindings.get(sessionID)
      if (existing) return existing
      const identity = await resolveSessionWorkspace(sessionID)
      if (events.signal.aborted || !identity.workspace) {
        if (!events.signal.aborted) unresolvedIdentity(identity.reason)
        return null
      }
      if (invalidatedSessions.has(sessionID) || promptRoutes.get(sessionID) !== prompt) return null
      let hooks = null
      try { hooks = await enforcementFor(identity.workspace) } catch {}
      if (events.signal.aborted || invalidatedSessions.has(sessionID) || promptRoutes.get(sessionID) !== prompt) return null
      return bindSessionWorkspace(sessionID, identity.workspace, hooks)
    }
    const registerWorkflowTool = async () => {
      if (typeof ctx.tool?.transform !== "function") return
      const text = { type: "string" }, list = { type: "array", items: text }
      const stage = { stageId: text, goal: text, task: text, agent: text, dependsOn: list,
        writeSet: { ...list, description: "files, or folders that end with /; no wildcards" }, checkCommand: text, passCondition: text }
      const fields = {
        command: { type: "string", enum: ["plan", "start", "revision", "obligation", "binding", "stage-binding", "step", "escape", "block"] },
        requirement: { type: "array", items: { type: "string" } }, stages: { type: "array", items: { type: "object", properties: stage, required: Object.keys(stage) } },
        strategy: { type: "string" }, evidence: { type: "string" }, reasonCode: { type: "string" },
        scope: { type: "string" }, stageId: { type: "string" }, obligationId: { type: "string" },
        disposition: { type: "string" }, stepId: { type: "string" }, bindingId: { type: "string" },
      }
      const registration = await ctx.tool.transform(editor => editor.add({
        name: "harness_workflow",
        description: "Record and resolve the selected Harness workflow for this OpenCode session.",
        input: { type: "object", properties: fields, required: ["command"], additionalProperties: false },
        options: { permission: "harness_workflow" },
        async execute(input, toolContext) {
          const allowed = {
            plan: ["command", "requirement", "strategy", "evidence"], start: ["command", "stages"], revision: ["command"],
            obligation: ["command", "obligationId", "disposition", "evidence", "reasonCode", "scope"],
            binding: ["command", "stepId", "bindingId", "disposition", "evidence", "reasonCode"],
            "stage-binding": ["command", "stageId", "bindingId", "disposition", "evidence", "reasonCode"],
            step: ["command", "stepId", "disposition", "evidence", "reasonCode"],
            escape: ["command", "stageId", "reasonCode", "scope", "evidence"],
            block: ["command", "evidence"],
          }
          const command = input?.command
          if (!allowed[command] || Object.keys(input).some(key => !allowed[command].includes(key))) {
            throw new Error("unsupported workflow command or field")
          }
          const sessionID = toolContext?.sessionID
          if (typeof sessionID !== "string" || !sessionID || events.signal.aborted) throw new Error("OpenCode session is unavailable")
          const prompt = promptRoutes.get(sessionID)
          const binding = sessionBindings.get(sessionID)
          if (!prompt || prompt.status !== "resolved" || !binding?.workspace || binding.workspace !== prompt.workspace || invalidatedSessions.has(sessionID)) {
            throw new Error("workflow tool has no active session/workspace binding")
          }
          const identity = await resolveSessionWorkspace(sessionID)
          if (!identity.workspace || identity.workspace !== binding.workspace || events.signal.aborted) throw new Error("OpenCode session workspace binding is stale")
          if (typeof ctx.permission?.assert !== "function") throw new Error("OpenCode workflow permission check is unavailable")
          await ctx.permission.assert({ action: "harness_workflow", resources: ["*"], sessionID, agent: toolContext.agent })
          const runtime = requireFromPlugin(join(HARNESS_ROOT, "hooks", "scripts", "lib", "workflow-runtime.js"))
          const workflowContext = runtime.loadWorkflow({ session_id: sessionID, cwd: binding.workspace, host_id: "opencode" })
          if (workflowContext.workflow?.sessionId !== sessionID || realpathSync.native(workflowContext.root) !== realpathSync.native(binding.workspace)) throw new Error("workflow state does not match the OpenCode session")
          const flagNames = { reasonCode: "--reason-code", scope: "--scope", evidence: "--evidence", stageId: "--stage-id", obligationId: "--obligation-id", disposition: "--disposition", stepId: "--step-id", bindingId: "--binding-id", strategy: "--strategy" }
          const argv = [join(HARNESS_ROOT, "hooks", "scripts", "workflow-control.js"), command, "--session-id", sessionID]
          for (const key of allowed[command].slice(1)) {
            const value = input[key]
            if (value === undefined) continue
            if (key === "stages") continue
            if (key === "requirement") {
              if (!Array.isArray(value) || !value.length || value.some(item => typeof item !== "string")) throw new Error("requirement must be a non-empty array of strings")
              for (const item of value) argv.push("--requirement", item)
            } else {
              if (typeof value !== "string" || !value.trim()) throw new Error(`${key} must be a non-empty string`)
              argv.push(flagNames[key], value)
            }
          }
          // The stage file lies outside the workspace, where a headless worker may not write. A refused start changes nothing.
          const stagesFile = join(workflowContext.sessionDir, "workflow-stages.json")
          const publish = content => { writeFileSync(`${stagesFile}.${sessionID}.tmp`, content, { flag: "wx" }); renameSync(`${stagesFile}.${sessionID}.tmp`, stagesFile) }
          const before = input.stages && existsSync(stagesFile) ? readFileSync(stagesFile, "utf8") : null
          if (input.stages) publish(JSON.stringify(input.stages, null, 2) + "\n")
          const undo = () => { if (input.stages) before === null ? rmSync(stagesFile, { force: true }) : publish(before) }
          const result = await new Promise((resolveResult, reject) => {
            const child = spawn(harnessRuntime(), argv, { cwd: binding.workspace, env: { ...process.env, HARNESS_WORKSPACE_ROOT: binding.workspace }, shell: false, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] })
            let stdout = "", stderr = ""
            child.stdout.setEncoding("utf8"); child.stderr.setEncoding("utf8")
            child.stdout.on("data", chunk => { stdout += chunk })
            child.stderr.on("data", chunk => { stderr += chunk })
            child.once("error", reject)
            child.once("close", code => code === 0 ? resolveResult(stdout.trim()) : reject(new Error(stderr.trim() || `workflow controller exited ${code}`)))
          }).catch(error => { undo(); throw error })
          try {
            const response = JSON.parse(result)
            delete response.activeStepCommands
            if (response.activeStep) {
              response.nextActions = [
                ...[...(response.activeStep.requiredBindings || []), ...(response.activeStep.optionalBindings || [])]
                  .filter(binding => binding.status !== "loaded")
                  .map(binding => ({ tool: "harness_workflow", command: "binding", stepId: response.activeStep.id, bindingId: binding.id, disposition: "loaded", evidence: "<binding evidence>" })),
                { tool: "harness_workflow", command: "step", stepId: response.activeStep.id, disposition: "pass", evidence: "<completion evidence>" },
              ]
            }
            if (Array.isArray(response.activeStages)) response.nextActions = response.activeStages.flatMap(stage =>
              [...(stage.requiredBindings || []), ...(stage.optionalBindings || [])]
                .filter(binding => binding.status !== "loaded")
                .map(binding => ({ tool: "harness_workflow", command: "stage-binding", stageId: stage.stageId, bindingId: binding.id, disposition: "loaded", evidence: "<binding evidence>" })))
            return { content: [{ type: "text", text: JSON.stringify(response) }] }
          } catch { return { content: [{ type: "text", text: result }] } }
        },
      }))
      workflowToolRegistration = registration
      workflowToolRegistered = true
    }
    try { await registerWorkflowTool() } catch { workflowToolRegistered = false }
    const deliverLedgerLessons = event => {
      const sessionID = event?.sessionID
      if (typeof sessionID !== "string" || !sessionID || (event.kind && event.kind !== "primary")) return
      const lessons = pendingLedgerLessons.get(sessionID)
      if (!lessons?.length) return
      const workspace = sessionBindings.get(sessionID)?.workspace
      if (!Array.isArray(event.system) || invalidatedSessions.has(sessionID) || !workspace
        || lessons.some(lesson => getWorkspaceKey(lesson.workspace) !== getWorkspaceKey(workspace))) {
        releaseSessionLedger(sessionID)
        return
      }
      try {
        event.system.push(...lessons.map(lesson => ({ type: "text", text: lesson.result.text })))
        pendingLedgerLessons.delete(sessionID)
      } catch {
        releaseSessionLedger(sessionID)
      }
    }

    await ctx.session.hook("prompt", event => {
      if (events.signal.aborted) return
      return trackPending(async () => {
        try {
          if (events.signal.aborted || typeof event?.sessionID !== "string" || typeof event.prompt?.text !== "string") return
          const messageID = event.messageID || event.messageId || null
          const previous = promptRoutes.get(event.sessionID)
          if (messageID && previous?.messageID === messageID) {
            await previous.routerPromise
            return
          }
          const priorObservation = previous?.observing ? previous : previous?.priorObservation
          invalidatedSessions.delete(event.sessionID)
          const prompt = { messageID, text: event.prompt.text, routerOutput: null, routerPromise: null,
            workspace: null, hooks: null, status: "pending", observing: false, completionReceived: false, priorObservation }
          promptRoutes.set(event.sessionID, prompt)
          prompt.routerPromise = (previous?.routerPromise || Promise.resolve())
            .catch(() => null)
            .then(async () => {
              if (events.signal.aborted || promptRoutes.get(event.sessionID) !== prompt) return
              const identity = await resolveSessionWorkspace(event.sessionID)
              if (events.signal.aborted || promptRoutes.get(event.sessionID) !== prompt) return
              if (!identity.workspace) {
                prompt.status = "failed"
                unresolvedIdentity(identity.reason)
                return
              }
              prompt.workspace = identity.workspace
              try { prompt.hooks = await enforcementFor(prompt.workspace) } catch {}
              if (events.signal.aborted || promptRoutes.get(event.sessionID) !== prompt) return
              bindSessionWorkspace(event.sessionID, prompt.workspace, prompt.hooks)
              prompt.status = "resolved"
              finishPromptObservation(event.sessionID, prompt.priorObservation)
              prompt.priorObservation = null
              try {
                if (events.signal.aborted) return
                const observations = systemOneObservations()
                if (observations && observations.enabled()) {
                  observations.handle({ hook_event_name: "UserPromptSubmit", host: "opencode", session_id: event.sessionID,
                    ...(prompt.messageID ? { turn_id: prompt.messageID } : {}), cwd: prompt.workspace, prompt: event.prompt.text })
                  prompt.observing = true
                }
              } catch { /* turn observation is always fail-open */ }
              if (events.signal.aborted) return
              const routerPayload = { host: "opencode", session_id: event.sessionID,
                ...(prompt.messageID ? { turn_id: prompt.messageID } : {}), cwd: prompt.workspace, prompt: event.prompt.text }
              const routerOutput = await runKernelRouter({ ...routerPayload, workflowTool: workflowToolRegistered }, events.signal,
                reason => routerUnavailable(reason, event.sessionID))
              if (!events.signal.aborted && promptRoutes.get(event.sessionID) === prompt) prompt.routerOutput = routerOutput
            })
          await prompt.routerPromise
        } catch { /* routing context is fail-open; do not reject prompt admission */ }
      })
    })
    await ctx.session.hook("context", event => {
      if (events.signal.aborted) return
      const sessionID = event?.sessionID
      const prompt = promptRoutes.get(sessionID)
      const output = !prompt?.completionReceived && prompt?.routerOutput
      if (output && (!event.kind || event.kind === "primary") && Array.isArray(event.system)
        && !event.system.some(part => part && part.text === output)) event.system.push({ type: "text", text: output })
      const reason = degradedReasons.get(sessionID)
      if (reason && (!event.kind || event.kind === "primary") && Array.isArray(event.system)
        && !degradedNoticeSessions.has(sessionID)) {
        event.system.push({
          type: "text",
          text: `Harness runtime unavailable (${reason}). Restore it using opencode-plugin/README.md → Installation.`,
        })
        degradedNoticeSessions.add(sessionID)
      }
      deliverLedgerLessons(event)
    })

    await ctx.tool.hook("execute.before", event => {
      if (events.signal.aborted) return
      return trackPending(async () => {
        if (events.signal.aborted) return
        const binding = await bindingForSession(event?.sessionID)
        if (events.signal.aborted || !binding?.workspace) return
        retryLedgerReleases()
        if ((event.tool === "bash" || event.tool === "shell") && typeof event.input?.command === "string") {
          queueLedgerLesson(pendingLedgerLessons, binding.workspace, event.sessionID, {
            phase: "action", tool: "shell", command: event.input.command, outcome: { failed: "unknown" },
          })
        }
        if (!binding.hooks) return
        return binding.hooks["tool.execute.before"](toolEventInput(event), { args: event.input })
      })
    })
    await ctx.tool.hook("execute.after", event => {
      if (events.signal.aborted) return
      return trackPending(async () => {
        if (events.signal.aborted) return
        const prompt = promptRoutes.get(event?.sessionID)
        const execution = observationExecutions.get(event?.sessionID)
        const ownsToolObservation = !execution || (execution.active && !execution.shared && execution.prompt === prompt)
        const binding = await bindingForSession(event?.sessionID)
        if (events.signal.aborted || !binding?.workspace) return
        retryLedgerReleases()
        const errorOutput = event.status === "error"
          ? typeof event.error === "string" ? event.error
            : typeof event.error?.message === "string" ? event.error.message : undefined
          : undefined
        const metadataExit = Number.isFinite(event.result?.metadata?.exit)
          ? event.result.metadata.exit : null
        const resultExit = event.status === "completed" && metadataExit !== null
          ? metadataExit : null
        const resultFailed = resultExit !== null && resultExit !== 0
        const confirmedFailure = event.status === "error" || (metadataExit !== null && metadataExit !== 0)
        const resultOutput = typeof event.result?.output === "string" ? event.result.output
          : typeof event.result?.output?.output === "string" ? event.result.output.output : undefined
        const failureOutput = errorOutput ?? resultOutput
        if ((event.tool === "bash" || event.tool === "shell") && confirmedFailure && typeof event.input?.command === "string") {
          captureOpenCodeFailure(binding.workspace, event.sessionID, event, event.input.command, failureOutput, metadataExit)
        }
        if ((event.tool === "bash" || event.tool === "shell") && failureOutput !== undefined && typeof event.input?.command === "string") {
          queueLedgerLesson(pendingLedgerLessons, binding.workspace, event.sessionID, {
            phase: "failure", tool: "shell", command: event.input.command,
            outcome: { failed: event.status === "error" || resultFailed ? true : resultExit === null ? "unknown" : false,
              output: failureOutput },
          })
        }
        if (ownsToolObservation && prompt?.observing && promptRoutes.get(event.sessionID) === prompt) {
          observeOpenCodeTool(event, prompt.workspace)
        }
        if (!binding.hooks) return
        return binding.hooks["tool.execute.after"](toolEventInput(event), { args: event.input })
      })
    })

    const observeExecution = (sessionID, prompt, raw, succeeded) => {
      if (invalidatedSessions.has(sessionID)) return
      // V2 execution and delivery events share a durable session log. Without
      // its sequence, a terminal event cannot be bound to the current prompt.
      const seq = raw.durable?.seq
      if (!Number.isSafeInteger(seq)) return
      const execution = observationExecutions.get(sessionID)
      if (execution && seq <= execution.seq) return
      if (raw.type === "session.execution.started") {
        observationExecutions.set(sessionID, {
          seq, active: true, prompt: null, firstDelivery: null, shared: false,
        })
        return
      }
      if (raw.type === "session.inbox.delivered") {
        const inboxID = raw.data.inboxID
        if (!execution?.active || typeof inboxID !== "string" || !inboxID) return
        // The host uses the user prompt's message ID as its inbox ID.
        // Delivery and terminal events share the same ordered session log.
        if (inboxID === prompt?.messageID) execution.prompt = prompt
        if (execution.firstDelivery && execution.firstDelivery !== inboxID) execution.shared = true
        execution.firstDelivery ??= inboxID
        execution.seq = seq
        return
      }

      const target = execution?.prompt
      observationExecutions.set(sessionID, { seq, active: false, prompt: null })
      if (!target || target !== prompt || target.status !== "resolved" || target.completionReceived) return
      target.completionReceived = true
      if (!succeeded || execution?.shared || !target.observing) {
        finishPromptObservation(sessionID, target)
        promptRoutes.delete(sessionID)
        return
      }
      trackPending(async () => {
        try { await observeOpenCodeCompletion(sessionID, ctx, target, events.signal) }
        finally { if (promptRoutes.get(sessionID) === target) promptRoutes.delete(sessionID) }
      })
    }

    trackPending(async () => {
      try {
        for await (const raw of ctx.event.subscribe({ signal: events.signal })) {
          if (events.signal.aborted) break
          // OpenCode V2 events carry the session id at data.sessionID. A turn
          // completes with session.execution.succeeded; V2 sends no session.idle.
          const sessionID = raw.data && raw.data.sessionID
          const turnEnded = raw.type === "session.execution.succeeded"
          const unsuccessful = raw.type === "session.execution.interrupted" || raw.type === "session.execution.failed"
          const started = raw.type === "session.execution.started"
          const delivered = raw.type === "session.inbox.delivered"
          const lifecycleEvent = raw.type === "session.created" || raw.type === "session.deleted"
          if (typeof sessionID !== "string" || !sessionID) continue

          const prompt = promptRoutes.get(sessionID)
          if (started || delivered || turnEnded || unsuccessful) observeExecution(sessionID, prompt, raw, turnEnded)

          if (!turnEnded && !lifecycleEvent) continue
          retryLedgerReleases()
          if (raw.type === "session.deleted") invalidatedSessions.add(sessionID)
          else if (raw.type === "session.created") invalidatedSessions.delete(sessionID)
          if (lifecycleEvent) {
            degradedReasons.delete(sessionID)
            degradedNoticeSessions.delete(sessionID)
            releaseSessionLedger(sessionID)
            finishPromptObservation(sessionID, prompt?.priorObservation)
            finishPromptObservation(sessionID, prompt)
            promptRoutes.delete(sessionID)
            observationExecutions.delete(sessionID)
          }
          let bindings
          if (lifecycleEvent) {
            bindings = [...(sessionOwners.get(sessionID) || [])]
            if (!bindings.length && !invalidatedSessions.has(sessionID)) {
              const binding = await bindingForSession(sessionID)
              if (binding) bindings = [binding]
            }
          } else {
            const binding = await bindingForSession(sessionID)
            bindings = binding ? [binding] : []
          }
          const event = {
            type: turnEnded ? "session.idle" : raw.type,
            properties: { ...raw, ...(isRecord(raw.properties) ? raw.properties : {}), sessionID },
          }
          const delivery = trackPending(() => Promise.allSettled(bindings.filter(binding => binding?.hooks?.event)
            .map(binding => Promise.resolve().then(() => {
              if (events.signal.aborted && !lifecycleEvent) return
              return binding.hooks.event({ event })
            }))))
          if (!turnEnded) await delivery
          if (lifecycleEvent) {
            promptRoutes.delete(sessionID)
            sessionBindings.delete(sessionID)
            sessionOwners.delete(sessionID)
          }
        }
      } catch { /* aborting the host subscription is normal shutdown */ }
      finally { events.abort() }
    })
    return async () => {
      events.abort()
      try { await workflowToolRegistration?.dispose?.() } catch {}
      while (pendingEvents.size) await Promise.allSettled([...pendingEvents])
    }
  },
}

// Build the V1-shaped (input, output) pair the legacy hooks expect from the
// V2 tool-hook event: legacy telemetry reads callID/agentID/sessionID and
// `.args`, and edit detection reads output.args, which is the same input args
// object in the V2 API.
function toolEventInput(event) {
  const input = event.input && typeof event.input === "object" ? event.input : {}
  return {
    ...input,
    args: input,
    tool: event.tool,
    sessionID: event.sessionID,
    agentID: event.agent,
    callID: event.id,
    callId: event.id,
  }
}
