## Summary

<!-- Describe the scope and purpose of this change. Link related issues if applicable. -->

## Evidence Layer

Report the highest verification layer established for this change (see [AGENTS.md](AGENTS.md) and [docs/hosts/platform-capabilities.md](docs/hosts/platform-capabilities.md)):

- [ ] Package / build / manifest consistency
- [ ] Deterministic mechanism tests (`npm test`, `npm run test:mechanism`, etc.)
- [ ] Live-host session evidence (specify host, version, and OS)
- [ ] Behavioral / benchmark evidence

## Checklist

- [ ] PR title follows [Conventional Commits](CONTRIBUTING.md#conventional-commits-and-releases) and no package/plugin versions were manually bumped
- [ ] Relevant local quality gates pass (`npm run verify:all -- --fast` or targeted gates from `CONTRIBUTING.md`)
- [ ] Generated docs/manifests synced if applicable (`npm run docs:sync`, `npm run plugin:sync`)
- [ ] `CHANGELOG.md` updated under `[Unreleased]` for user-visible changes
