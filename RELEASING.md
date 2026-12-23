# Releasing Harness Everything

Harness releases are stable SemVer releases generated automatically from Conventional Commit history on `main`. Do not manually choose or bump a release version in normal pull requests.

## Version policy

`semantic-release` compares `main` with the latest stable `vX.Y.Z` tag and selects the highest required bump:

| Commit | Release |
| --- | --- |
| `BREAKING CHANGE:` footer or breaking `!` | major |
| `feat:` | minor |
| `fix:` / `perf:` / `refactor:` / `build:` / `revert:` | patch |
| `docs:` / `test:` / `ci:` / `style:` / `chore:` | none |

There are no alpha, beta, or rc release channels. Historical prerelease tags remain history, but new releases come only from `main` and use `vX.Y.Z` tags.

Do not hard-code a "current release baseline" in this guide. `semantic-release` discovers the latest stable tag from Git history on each run, and release evidence belongs in [docs/engineering/release-evidence.md](docs/engineering/release-evidence.md).

## Runtime contract

The release job uses the repository's primary Node runtime from the checked-in current-state policy: Node.js 24 today, with Node.js 22 retained as the minimum supported product runtime. The generated source-of-truth summary is [docs/engineering/repository-contract.md](docs/engineering/repository-contract.md).

When changing Node versions, GitHub Action majors, or workflow triggers, run:

```bash
npm run docs:sync
npm run test:repo-contract
```

## Release flow

A push to `main` runs the full reusable CI gate and then semantic-release. A manual `workflow_dispatch` run is available for a safe retry.

1. Check out full Git history and tags.
2. Run the same CI jobs used for pull requests, including the Node 22 minimum-runtime compatibility lane.
3. Analyze Conventional Commits since the latest stable release.
4. Exit without publishing when there is no releasable commit.
5. Calculate the next stable SemVer.
6. Run `scripts/release-version-sync.js` to synchronize package, Claude, OpenAI/Codex, OpenCode, lockfile, and changed canonical skill version fields.
7. Regenerate and verify plugin packages, then generate and validate the release-only `sbom.cdx.json` CycloneDX 1.7 file.
8. Update `CHANGELOG.md` and create `chore(release): X.Y.Z [skip ci]`.
9. Create tag `vX.Y.Z`, publish npm with provenance (including the generated SBOM), create the GitHub Release with the SBOM attached, and retain the same file as an Actions artifact.

The reusable CI gate also generates and uploads a self-contained host plugin at the tested commit, using `scripts/host-plugin-stage.js`. The [distribution migration evidence](docs/hosts/openai-plugin.md#generated-host-distribution-706) records its parity checks. After `semantic-release`, the release job runs `scripts/host-plugin-publish.js --push`, which publishes the package generated from the new tag to the `host-plugin` branch that the Codex marketplace installs from; it is a no-op without a new release, and rerunning the job repairs a missed publication. The release commit carries only versioned manifests and canonical `SKILL.md` files, never the generated package.

The SBOM is generated from the release `package.json`/`package-lock.json` as CycloneDX 1.7, the current 1.x format, to satisfy consumers and regulatory baselines requiring CycloneDX 1.6 or later. It is intentionally not committed to Git. The release publishes `sbom.cdx.json` in the npm tarball and as a GitHub Release asset, while the workflow also retains it as an Actions artifact.

The release commit and tag are pushed over SSH with the `RELEASE_DEPLOY_KEY` write deploy key, because ruleset `main-protected` requires status checks on `main` and a personal repository cannot list the GitHub Actions app as a bypass actor; the deploy key is the ruleset's only always-bypass actor besides PR-merge bypass for admins (#381). `GITHUB_TOKEN` stays in use for GitHub API calls (releases, comments).

Release concurrency is serialized so two updates to `main` cannot publish competing versions.

## Version ownership

The following checked-in fields are release outputs and are synchronized together:

- `package.json`
- `package-lock.json` and its root package entry
- `.claude-plugin/plugin.json`
- `.claude-plugin/marketplace.json`
- `plugins/harness-everything/plugin.json`
- `plugins/harness-everything/.codex-plugin/plugin.json`
- `opencode-plugin/plugin.json`
- `metadata.version` for canonical skills changed since the previous release tag; when a top-level skill changes, all nested sub-skill `SKILL.md` files inherit that same release version

Unchanged skills keep the version of the release in which they last changed. This preserves useful per-skill provenance while removing manual version edits from normal PRs.

The release workflow passes the previous stable tag explicitly:

```bash
node scripts/release-version-sync.js 1.2.3 --base v1.2.2
node scripts/release-version-sync.js --check 1.2.3 --base v1.2.2
node scripts/release-version-sync.js --validate 1.2.3
```

Prerelease/build suffixes such as `1.2.3-beta` or `1.2.3+meta` are rejected.

The release SBOM can be checked independently with:

```bash
npm run test:release:sbom
```

## Contributor requirements

The final commit that lands on `main` must use a Conventional Commit type because it is release input. With squash merging, the PR title becomes especially important. Use `feat`, `fix`, `perf`, `refactor`, `build`, or `revert` when a shipped change needs a release, and use non-releasing types for changes that should not publish.

Keep human-authored pending notes under `[Unreleased]` in `CHANGELOG.md`; semantic-release owns stable release headings and release notes.

## Verification and evidence

The release workflow runs the reusable CI gate before semantic-release. After publication, verify the workflow, GitHub Release, and npm registry rather than inferring publication from source state:

```text
gh run list --workflow release.yml --limit 5
gh run view <run-id> --json conclusion,headSha,jobs
gh release view v<version> --json tagName,publishedAt,url,assets
gh run view <run-id> --json conclusion,headSha,jobs,artifacts
npm view harness-everything version dist-tags --json
```

Record release evidence in [docs/engineering/release-evidence.md](docs/engineering/release-evidence.md) when the release process requires an auditable observation.

## Failure and retry

A failure before tag/publication leaves no completed release. Running the workflow again against unchanged commit history calculates the same next version. Once a release tag exists, semantic-release treats it as the new baseline and will not republish that version. The generated release commit uses `[skip ci]` and a non-releasing `chore` type to prevent recursive releases.
