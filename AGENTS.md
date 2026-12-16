# Crossclause

Before planning or making changes, read the [contribution workflow](CONTRIBUTING.md) and [requirements index](docs/requirements/README.md). Follow both for every task. For specification-only requests, do not implement the application.

Keep project documentation in British English. Discuss decisions with the user in Russian unless they request another language. Record answers in English in the relevant canonical section.

For every automated development iteration follow the [roadmap](docs/roadmap.md) and [verification workflow](docs/verification.md). Run `node scripts/verify-cycle.mjs` after changes and inspect the new report before handover. Report regressions, untested work and the run ID. Never mark a requirement verified from documentation alone.

Work from current main on short-lived branches. Follow [branch and commit rules](CONTRIBUTING.md) and [version policy](VERSIONING.md). Keep generated release files for Release Please. Never merge a release PR or publish a tag without explicit authorisation. See the [release guide](RELEASING.md).
