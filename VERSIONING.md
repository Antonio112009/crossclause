[Home](README.md) · [Release guide](RELEASING.md) · [Change log](CHANGELOG.md)

# Versioning Crossclause

We follow [Semantic Versioning 2.0.0](https://semver.org/spec/v2.0.0.html). The application and self-hosted distribution share a version. Git tags add a leading `v`. The initial `0.0.0` in `version.txt` is a development placeholder. Only a published release establishes a version.

## What users can rely on

The compatibility boundary covers documented HTTP endpoints, MCP tools and schemas, plugin interfaces, configuration keys, persisted contracts and templates, exports promised by the format specification and supported database upgrade paths. Internal components can change independently. Document experimental interfaces explicitly. Keep API and storage schema identifiers separate from the product version.

| Squash title | Release effect | Example |
| --- | --- | --- |
| `fix`, `perf` | Patch | Restore missing PDF footnotes |
| `feat` | Minor | Add an optional MCP tool |
| Any type with `!` | Minor during 0.x, major from 1.0 | Remove a documented field |
| `docs`, `test`, `ci`, `chore`, `refactor`, `build`, `style` | No release on their own | Revise a guide |

The highest applicable change wins. Mark incompatible changes in the title even when the description includes a BREAKING CHANGE footer. Explain the affected versions, replacement, migration, downtime and recovery before merge. Give users a deprecation window where possible.

## Release sequence

The first runnable prototype targets **v0.1.0-alpha.1**. Test a clean install, edit and reopen a synthetic contract and inspect one export before approving it. The following checkpoints guide planning. Split or extend them as necessary.

| Target | Demonstration |
| --- | --- |
| 0.1–0.2 | Self-hosting, organisation access and projects |
| 0.3–0.4 | Structured drafting, collaborative editing and history |
| 0.5–0.6 | Templates, export, references, search and local checks |
| 0.7–0.9 | Assistant, sources, scenarios and integrations |
| 1.0.0-beta.1 | Integrated pilot on synthetic data |
| 1.0.0-rc.1 | Candidate with tested upgrades, recovery and release artefacts |
| 1.0.0 | M0 and M1 gates pass, compatibility documented, release reviewed |

All 0.x builds and suffixed versions are preview releases. An alpha explores feasibility, a beta gathers feedback and an rc is a proposed stable build. Milestones in the [roadmap](ROADMAP.md) measure evidence independently of release numbers. Never move a published tag or reuse a version.

## Feature flags

Integrate small changes behind a default-off flag when a feature is incomplete. Record the owner, linked requirements, default, deployment scope, expiry milestone and removal issue. Test both settings and rollback. Enforce access on the server for UI, API, MCP and jobs. Disabled features must cause no writes or model calls. A flag never grants access. Remove it once the rollout and rollback window close.
