# Security Policy

**Harness Everything** (npm package `harness-everything`, CLI `harness`) is an AI Agent Behavior and Orchestration Runtime (AI Agent Harness) providing skills, routing, lifecycle hooks, and host integrations.

## Supported Versions

Security fixes are applied on a best-effort basis to the latest released minor version line. Older minor and major versions are not supported; users should upgrade to the latest release.

| Version | Supported |
| --- | --- |
| Latest released minor line | Yes (security and bug fixes) |
| Older minor / major versions | No |
| `main` (unreleased) | Development / pre-release |

## Reporting a Vulnerability

If you discover a security vulnerability in Harness Everything, please report it responsibly.

**Do not open a public issue for security vulnerabilities.**

- If GitHub Security Advisories / private vulnerability reporting is available on the repository, you may submit a private report there.
- Otherwise (or if you prefer direct contact), email: `dyphn1@hotmail.com`

Please include:
- Description of the vulnerability
- Steps to reproduce
- Potential impact
- Affected version and host environment (if applicable)

## Response Timeline

Harness Everything is an open-source project; the following timelines are **best-effort targets** rather than contractual SLAs:

- **Acknowledgement:** within 48 hours
- **Initial assessment and fix or mitigation plan:** within 7 days for confirmed vulnerabilities

## Scope

This policy covers the `Harness-everything` repository, the published `harness-everything` npm package (and `harness` CLI), and the packaged host plugins and lifecycle hooks. (Note: the public OpenAI Skills-only submission artifact in `submission/openai/` is a skills-only listing without local lifecycle hooks.)

## Release Supply-Chain Posture

- **npm Trusted Publishing:** Official releases are published from GitHub Actions using npm OIDC Trusted Publishing with provenance (`NPM_CONFIG_PROVENANCE=true`), without long-lived npm publish tokens.
- **SBOM:** Each release generates and validates a CycloneDX Software Bill of Materials (`sbom.cdx.json`) attached to the corresponding GitHub Release.

## Hooks and Runtime Behavior

Harness Everything installs or packages execution hooks and host adapters (such as the action gate, scope guard, and stop gate in Claude Code, and corresponding mechanisms in supported hosts). These mechanisms:

- Enforce file-scope boundaries
- Track verification state
- Block unsafe operations

If you find a bypass or unintended behavior in these mechanisms, please report it using the private channels above.
