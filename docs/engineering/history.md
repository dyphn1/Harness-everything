# Engineering: History

What was tried, why it changed and what was removed. For the current behavior, see [README.md](README.md).

## A real release path

The project began without an installer test, a release job or a clear layout. Each was added, and versions now come from the commit history.

| Issue | Subject | Closed |
| --- | --- | --- |
| [#2](https://github.com/dyphn1/Harness-everything/issues/2) | CI: no end-to-end installer verification (installer.js / self-heal.js never run against a fixture repo) | 2026-08-26 |
| [#6](https://github.com/dyphn1/Harness-everything/issues/6) | Release pipeline: no release.yml, no npm publish, no commitlint (0.3.4-beta never published) | 2026-08-29 |
| [#7](https://github.com/dyphn1/Harness-everything/issues/7) | Repo structure: 50+ top-level entries, no skills/ convention — skills indistinguishable from infra | 2026-08-29 |
| [#104](https://github.com/dyphn1/Harness-everything/issues/104) | feat(release): adopt semantic-release for git-log-driven versioning and automated publishing | 2026-09-15 |
| [#117](https://github.com/dyphn1/Harness-everything/issues/117) | docs/ci: align current workflow docs and migrate Node baseline to 22/24 | 2026-09-16 |
| [#222](https://github.com/dyphn1/Harness-everything/issues/222) | feat(release): generate and publish CycloneDX SBOM with npm release | 2026-09-22 |
| [#415](https://github.com/dyphn1/Harness-everything/issues/415) | chore(release): CHANGELOG has ten [Unreleased] headings; keep exactly one and guard it | 2026-11-10 |

## The same result on every system

Installation, updates and saved state were made to behave alike, and Windows file identity was corrected.

| Issue | Subject | Closed |
| --- | --- | --- |
| [#42](https://github.com/dyphn1/Harness-everything/issues/42) | fix(state): converge all runtime state into ~/.agents/harness-everything - cwd-derived paths scatter temp files | 2026-09-10 |
| [#80](https://github.com/dyphn1/Harness-everything/issues/80) | [Installer/Docs] enforce cross-platform skill target parity and install/uninstall symmetry | 2026-09-16 |
| [#221](https://github.com/dyphn1/Harness-everything/issues/221) | feat(distribution): add cross-platform plugin install/update command | 2026-09-22 |
| [#548](https://github.com/dyphn1/Harness-everything/issues/548) | fix(windows): file-identity comparisons lose precision without bigint stat | 2026-11-26 |

## Smaller and safer upkeep

Most generated copies left the repository; the manifests, hook registrations and three protected scripts stayed. In the same period, dependencies were upgraded together, and tests stopped writing into the checkout.

| Issue | Subject | Closed |
| --- | --- | --- |
| [#601](https://github.com/dyphn1/Harness-everything/issues/601) | chore(ci): migrate release SBOM artifact upload to v7 and verify release contract | 2026-12-04 |
| [#602](https://github.com/dyphn1/Harness-everything/issues/602) | chore(deps): coordinate Commitlint 21 upgrade with Node floor and release-message contract | 2026-12-04 |
| [#621](https://github.com/dyphn1/Harness-everything/issues/621) | test(590-bindings): keep the repository root read-only in withArtifact fixture setup | 2026-12-05 |
| [#706](https://github.com/dyphn1/Harness-everything/issues/706) | refactor(distribution): reduce tracked generated plugin duplication | 2026-12-21 |
