---
id: E-0041
signature: python-bytecode-in-shipped-tree
class: test-isolation
title: "Python tests and module imports wrote __pycache__ into the shipped harness-everything tree, failing the installer stale-tree check"
sites:
  - harness-everything/scripts/system-one/cua_adapter.py
  - harness-everything/scripts/system-one/layer.py
  - scripts/verify-install.js
  - ci/mechanism-system-one-install.test.js
  - ci/system-one-fit-layer-test.py
  - "scripts/__pycache__/ (git-ignored residue)"
violates: 'scripts/verify-install.js: "checks its package version, every recorded skill, and the complete file tree, so an old install is reported as stale instead of looking healthy."'
scope: in
status: open
mechanism_ref: null
episodes:
  - episode: 233-bytecode-in-packages
    feature: "#233 distribution packaging hygiene"
    date: 2026-09-23
    closed: true
    rounds:
      - round: 0
        change: null
        review: "OpenAI submission file list inspection"
        result: "Python test runs importing `cua_adapter.py` left `__pycache__/*.pyc` in the source tree; plugin sync, the skills installer, and the OpenAI submission bundler then shipped the bytecode."
      - round: 1
        change: "Commit `58135aef`: existing Python tests set `sys.dont_write_bytecode = True`, and all three copiers skip `__pycache__` / `.pyc` / `.pyo` via `isPackagingNoise` (`scripts/lib/packaging-noise.js`)."
        review: "ci/mechanism-packaging-bytecode.test.js"
        result: "Copiers exclude packaging noise; episode closed for the initial suite."
  - episode: 569-runtime-floor-installer-stale-tree
    feature: "#567/#569 H-layer Python module and tests (PR #569)"
    date: 2026-11-30
    closed: true
    rounds:
      - round: 0
        change: null
        review: "hosted CI `runtime-floor` job on PR #569 (failed twice)"
        result: "`cua_adapter.py` imported sibling `layer.py` via `exec_module`, `ci/mechanism-system-one-install.test.js` spawned `python` without `-B`, and `ci/system-one-fit-layer-test.py` omitted `sys.dont_write_bytecode = True`. Because `npm test` runs before `node ci/installer-roundtrip.test.js`, Python wrote `__pycache__` into `harness-everything/scripts/system-one/`; `copyDir` skipped `__pycache__`, while `scripts/verify-install.js` `fileTreeHash` hashed the source tree including `__pycache__`, failing with `STALE tree: harness-everything differs from source`."
      - round: 1
        change: "Commits `476542e7` (`cua_adapter.py` sets `sys.dont_write_bytecode = True` around `layer.py` load) and `4df5697e` (`-B` in `ci/mechanism-system-one-install.test.js` probe and `sys.dont_write_bytecode = True` in `ci/system-one-fit-layer-test.py`)."
        review: "clean `npm test` + `ci/installer-roundtrip.test.js` and PR #569 merge (`64412f6d`)"
        result: "No bytecode written into `harness-everything/`; installer round-trip passed. Tests importing `scripts/*.py` without `dont_write_bytecode` still leave git-ignored `scripts/__pycache__/`."
---

## Cue

`node ci/installer-roundtrip.test.js` (or `verify-install`) fails after `npm test` with `STALE tree: harness-everything differs from source`, or Python test runs leave `__pycache__/*.pyc` inside the shipped skill tree or `scripts/`.

## What happened

In #233 (`58135aef`), Python tests wrote `__pycache__` into the shipped `harness-everything/` tree; copiers were updated to skip `isPackagingNoise`, and existing Python tests set `sys.dont_write_bytecode = True`. In PR #569, new Python imports (`layer.py` loaded by `cua_adapter.py`, the install probe in `ci/mechanism-system-one-install.test.js`, and `ci/system-one-fit-layer-test.py`) wrote bytecode back into `harness-everything/`. On hosted `runtime-floor` (`npm test` followed by `node ci/installer-roundtrip.test.js`), `copyDir` skipped `__pycache__` while `scripts/verify-install.js` hashed it in the source tree, failing the stale-tree check twice. Fixed by `476542e7` and `4df5697e`.

## Lesson

- Every Python test and every shipped Python loader under `harness-everything/` must suppress bytecode (`sys.dont_write_bytecode = True` or `python -B`) before importing sibling or repo modules.
- When adding Python code under a shipped skill directory, verify the full `npm test` -> `node ci/installer-roundtrip.test.js` sequence in order, not each check in isolation.
- Until `scripts/verify-install.js` ignores `isPackagingNoise` (matching `scripts/lib/skills.js`) or a check fails on `__pycache__` in shipped trees, any unguarded import under `harness-everything/` breaks `runtime-floor`.

## Evidence

- #233 (`58135aef`, 2026-09-23): `scripts/lib/packaging-noise.js`, `ci/mechanism-packaging-bytecode.test.js`.
- #567 / PR #569 (2026-11-30, merged `64412f6d`): hosted `runtime-floor` failed twice; fixes `476542e7` and `4df5697e`.
