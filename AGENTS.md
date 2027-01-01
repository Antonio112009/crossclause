# Crossclause

For a time-limited development session, use the [Codex goal and handover loop](GOAL.md) after reading the required project guides below.

Before planning or making changes, read the [contribution workflow](CONTRIBUTING.md) and [requirements index](docs/requirements/README.md). Follow both for every task. For specification-only requests, do not implement the application.

Keep project documentation in British English. Discuss decisions with the user in Russian unless they request another language. Record answers in English in the relevant canonical section.

For every automated development iteration follow the [roadmap](docs/roadmap.md) and [verification workflow](docs/verification.md). After changes, run the [affected suites](docs/verification.md#local-checks-and-the-full-cycle) locally. The full cycle runs in GitHub Actions on every pull request. Inspect its report before handover or merging. Report regressions, untested work and the run ID. Never mark a requirement verified from documentation alone.

Work from current main on short-lived branches. Follow [branch and commit rules](CONTRIBUTING.md) and [version policy](VERSIONING.md). Keep generated release files for Release Please. Never merge a release PR or publish a tag without explicit authorisation. See the [release guide](RELEASING.md).

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
