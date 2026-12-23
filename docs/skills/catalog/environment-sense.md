# Workflow: Environment Sense

> Detect OS, shell variant, and available dev tools at session start so commands use the right path, variable, and CLI syntax and avoid repeated execution errors.

Source of truth: `environment-sense/SKILL.md`.

## 1. Skill Behavior Workflow

```mermaid
graph TD
  SessionStart([Session start or complex terminal sequence]) --> Preflight[Run preflight.js from skill dir]
  Preflight --> PreflightOk{Preflight succeeded?}
  PreflightOk -->|yes| ParseOut[Parse OS shell PATH and CLIs]
  PreflightOk -->|no| FallbackProbe[Inspect environment_info and probe shell]
  FallbackProbe --> ParseOut
  ParseOut --> SelfHealAudit[Run install-repair.js --check when supported]
  SelfHealAudit --> Drift{Integration drift found?}
  Drift -->|ordinary detection| ReportOnly[Report only; do not mutate]
  Drift -->|explicit repair intent| Repair[Run supported platform repair]
  ReportOnly --> AdoptSyntax[Adopt shell-specific syntax]
  Repair --> AdoptSyntax
  AdoptSyntax --> DoneCtx([Session context aligned])
```

```mermaid
graph TD
  Adopted[Adopted syntax context] --> GitBash[Git Bash: forward slash and dollar-VAR with Unix cmds]
  Adopted --> PowerShell[PowerShell: env-prefix vars with cmdlets]
  Adopted --> CmdShell[CMD: backslash and percent-VAR with dir del copy]
  GitBash --> GuardCwd[Stay inside process cwd]
  PowerShell --> GuardCwd
  CmdShell --> GuardCwd
  GuardCwd --> Evidence{Does the result contradict assumptions or reveal unknown impact?}
  Evidence -->|yes| ZoomChoice[Agent may choose approach-reassess]
  Evidence -->|not yet| ContinueRun[Continue with aligned syntax]
  ZoomChoice --> ContinueRun
```

## 2. Triggering and Routing Path

```mermaid
graph LR
  StartTrigger[Session start request] --> EnvDetect[environment-sense SKILL]
  ComplexSeq[Complex terminal sequence] --> EnvDetect
  EnvDetect --> AlignedRun[Aligned command execution]
  AlignedRun --> Evidence{Would reassessment improve the next step?}
  Evidence -->|yes| ZoomOut[Agent-initiated approach-reassess]
  Evidence -->|no; next check is justified| AlignedRun
  ZoomOut --> AlignedRun
```

## 3. Real-World Use Case

A session starts on Windows with PowerShell as the active shell. The agent needs to list files and check Node availability before running tests.

1. Run `node "<skill-dir>/scripts/preflight.js"` to detect Windows + PowerShell + available CLIs.
2. Where the local Harness runtime exists, run install-repair in `--check` mode only; report drift without changing hooks or advisory files.
3. If the helper/runtime is absent (for example a skills-only distribution), report that the local repair surface is unavailable and continue without searching parent/cache paths.
4. Only an explicit install/setup/repair request may invoke mutating install-repair. OpenCode keeps its separate plugin installation/runtime boundary.
5. Adopt PowerShell syntax for paths and env vars instead of Git Bash assumptions. If `preflight.js` cannot run, inspect `<environment_info>` and probe minimally.
6. Stay inside `process.cwd()`. A first failure may justify reassessment when it contradicts assumptions or reveals an unknown impact boundary; continue when new evidence justifies the next check.

```mermaid
graph TD
  AgentGoal[Need to list files and check Node on Windows] --> DetectEnv[Run session-start detection]
  DetectEnv --> FoundShell[Detected PowerShell on Windows]
  FoundShell --> UseCmd[Use PowerShell syntax for listing and env lookup]
  UseCmd --> CmdResult{Command works?}
  CmdResult -->|yes| ProceedTask[Proceed with task]
  CmdResult -->|no; evidence warrants reassessment| ZoomStep[Agent chooses approach-reassess]
```

## 4. Verification Check

- [ ] Detection ran at session start via `environment-sense/scripts/preflight.js`, with `<environment_info>` inspection and probing used only as fallback
- [ ] Adopted syntax matches detected shell: Git Bash uses `/`, `$VAR`, Unix cmds without `dir`/`del`; PowerShell uses `$env:VAR` and cmdlets; CMD uses `\`, `%VAR%`, `dir`/`del`/`copy` without Unix cmds
- [ ] All commands stayed inside `process.cwd()`; no commands ran outside the current project root
- [ ] Ordinary detection changed no workspace integration files; touchpoint inspection used `--check` or safely skipped an unavailable local runtime
- [ ] Mutating install-repair ran only for explicit install/setup/repair intent and only on a supported local platform surface
- [ ] OpenCode was kept on its separate plugin runtime; skills-only distributions did not assume a local installer
- [ ] No toolchain installation was attempted; scope stayed to detection and alignment
- [ ] Reassessment was agent-initiated when evidence warranted it; productive checks could continue without a count threshold
- [ ] Shell detail followed `environment-sense/references/shell-syntax-rules.md` where needed
