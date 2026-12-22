[Home](README.md) / [Requirements](docs/requirements/README.md)

# Contribution workflow

## Current contribution terms

Contribute only material you are authorised to submit. Identify third-party content and its licence. Check employer permissions where relevant. Unless a separate agreement applies, contributions are submitted under the [licence applicable to the material](LICENSING.md), consistent with [GitHub’s contribution terms](https://docs.github.com/en/site-policy/github-terms/github-terms-of-service#6-contributions-under-repository-license). Software contributions use AGPL-3.0-only and original documentation contributions use CC BY 4.0.

Contributors retain their existing rights. No copyright assignment or additional commercial relicensing permission is requested. The [CLA discussion draft](CLA.md) is inactive and requires no signature. See [sustainability](SUSTAINABILITY.md) for payment expectations and [governance](GOVERNANCE.md) for review and decisions.

## Working on a change

Use British English for the canonical documentation. Translate decisions from the conversation into the relevant section without maintaining a parallel translation. Describe user needs and Crossclause behaviour. Omit competitor names, links and comparisons. Retain legal and technical references.

1. Find the user or system action in the index and search the whole tree. Read dependencies including permissions, audit and failure behaviour. Mark assumptions and open questions explicitly. Distinguish proposals from decisions.
2. **Update requirements before implementation.** Cover controls, APIs, jobs, permissions, checks and changes to failure behaviour in one authoritative file. Reuse an accurate ID. For internal refactoring, identify the IDs whose behaviour must be preserved.
3. Choose an unused number and stable anchor. Register new sections and prefixes in the index. Use relative links elsewhere. Avoid copying rules into the README, schemas or model prompts.
4. For parallel work record IDs, paths, shared interface owner and dependencies in the task. Agree input, result and error examples first. Divide ownership by file. Before merging, review neighbouring changes and resolve duplicate numbers and overlapping meanings.
5. Include the ID in test names. Cover success, access denial, failure and retry. Update scenarios and guides. Run the checker below and relevant tests. In the change description record IDs, evidence, data impact, migration and rollback.
6. Mark verified only with a link to a passing test or manual report for current behaviour. Return changed behaviour to draft and reassess dependent checks. Retain replaced IDs as retired with successor links. Never reuse IDs.

## Entry format

```md
<a id="abc-001"></a>
### ABC-001 · M0 · draft · Action
Actor, preconditions, observable outcome and constraints.
**Acceptance.** Inputs, action and expected result, including rejection.
```

See the [delivery plan](docs/product.md) for milestones. Status values are draft (proposed), ready (agreed), implemented, verified and retired. Milestones do not imply completion.

Run `node scripts/check-requirements.mjs` to check local document links, uniqueness and entry structure. Reviewers assess semantic duplication, completeness and legal accuracy. Make this command a required check when introducing CI.

## Iteration evidence

Follow the [verification guide](docs/verification.md) for the required suite link, digest and gates. At each handover, including automated ones, run the [affected suites](docs/verification.md#local-checks-and-the-full-cycle) locally and inspect the full cycle in GitHub Actions. Merge only after that cycle passes on the final commit. When changing the catalogue, assign each active ID to exactly one package in the [roadmap](docs/roadmap.md). Run `node --test scripts/tests/*.test.mjs` after changing the checker or cycle runner.

When evidence or a requirement's status changes, run the full cycle locally and include the generated README and roadmap updates in the same commit. Never tick a generated checkbox by hand. GitHub Actions checks the committed snapshot against a fresh run.

## Dependency licences

Before adding or upgrading a package, run `node scripts/check-licences.mjs` in a clean checkout. The separate **Dependency licences / licences** workflow runs on pull requests, pushes to main and manual dispatch. It uses the [pnpm version in the architecture](docs/architecture.md) and a frozen install with lifecycle scripts and pnpmfile hooks disabled. It checks direct, transitive, development and optional packages installed on the runner using [pnpm's licence report](https://pnpm.io/cli/licenses). The documentation-only repository must report no manifest explicitly. A missing lockfile, unsupported layout, failed install or unreadable report must fail the check. Keep one root manifest and pnpm lockfile until workspace coverage is tested.

Prefer permissive dependencies. The policy in `license-policy.json` accepts exact licence identifiers. Any other declaration, including a compound expression, stops the check for review. Replace blocked packages or resolve missing metadata upstream. For other declarations a maintainer may approve an exception in `license-exceptions.json` after checking the actual terms and distribution. Record the exact package `name`, `version`, `license`, a `reason`, a review URL in `review` and an ISO date in `expires` (exclusive, UTC). Review policy and exception edits separately from the dependency decision. The check validates recorded fields only. Require maintainer review and the licences status in branch rules to enforce this before merging.

Before distribution, verify the actual licence texts and preserve required notices and source offers under the [licensing rules](LICENSING.md). Inspect copied components, other platforms' optional packages, images, fonts, models and other assets separately. A metadata scan cannot establish legal compatibility or detect vulnerabilities.

## Branches and commits

Use one trunk, `main`. Start a short-lived branch from current main per small task, for example `feat/clause-links` or `fix/pdf-breaks`. Integrate frequently through a pull request. Keep unfinished work behind [feature flags](VERSIONING.md). Use the same path for urgent fixes. The repository deletes merged head branches automatically where permitted.

Use [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/) for commits and PR titles. Write `type(scope)!: description` with an optional scope and optional breaking marker. Use lower-case types from the [version policy](VERSIONING.md). The required title check validates the default squash subject. Keep that subject when merging. Include requirement IDs, evidence and recovery notes in the PR body. Only squash merges are enabled. See the [release guide](RELEASING.md) before merging a release PR.

For each addition or upgrade, check the registry's latest stable release, supported runtimes, peer dependencies, licence and relevant release notes before editing the manifest. Pin the latest stable version that passes the project's compatibility checks. If it cannot be used, record the exact version, incompatibility and condition for revisiting the pin in the pull request. Use the same criteria when evaluating competing technologies and ask the project owner when suitable choices have materially different trade-offs.
