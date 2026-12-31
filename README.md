# Crossclause

<!-- progress:start -->
[![Verification](https://img.shields.io/github/actions/workflow/status/Antonio112009/crossclause/verify.yml?branch=main&label=checks&logo=githubactions&logoColor=white)](https://github.com/Antonio112009/crossclause/actions/workflows/verify.yml) [![Verified requirements: 69 of 157](https://img.shields.io/badge/verified-69%20of%20157-315d9d)](ROADMAP.md#progress) [![Licence: AGPL-3.0-only](https://img.shields.io/badge/licence-AGPL--3.0--only-183765)](LICENSE) [![Node.js 26](https://img.shields.io/badge/Node.js-26-367642?logo=nodedotjs&logoColor=white)](docs/verification.md) [![Last commit](https://img.shields.io/github/last-commit/Antonio112009/crossclause?color=315d9d)](https://github.com/Antonio112009/crossclause/commits/main/)
<!-- progress:end -->

Crossclause is a self-hosted workspace for teams that draft and review commercial contracts across multiple companies. Read linked clauses side by side, see what an edit might affect and keep a record of why the wording changed.

[Try the editor](#editor-demo) · [Set up a shared workspace](#shared-workspace) · [Roadmap](ROADMAP.md) · [Releases](https://github.com/Antonio112009/crossclause/releases)

![The Services Agreement editor with Fees and payment selected in the outline and the linked acceptance clause open beside the draft](docs/assets/services-agreement.png)

*All three screenshots show the development build [`1047e1bb`](https://github.com/Antonio112009/crossclause/tree/1047e1bb195f4c800e5b1b6871c86befd2540f04) from 31 December 2026. The published [v0.1.0-alpha.1](https://github.com/Antonio112009/crossclause/releases/tag/v0.1.0-alpha.1) predates the link map and proposal history.*

## When does the payment period start?

Suppose Northbank Studio delivers the work on Monday and Alder Works accepts it on Thursday. In the sample **Services Agreement**, clause 4 ties the 30-day payment period to Thursday’s acceptance.

Select **Clause 3** in **Fees and payment**. The side panel shows that the client has five business days to accept the work or report defects. Follow **Business Day** to check which days count. Choose **Back** to return to the acceptance clause without losing your place in the draft.

### Which other clauses need a second look?

With **Delivery and acceptance** open, choose **Link map** and then **Edit impact**. Read the map from left to right. Clause 3 relies on the definition of **Business Day** in clause 1. If you change how acceptance works, clause 4 is the place to check next.

![Edit impact connects the definition of Business Day to clause 3 on acceptance and clause 4 on payment](docs/assets/edit-impact.png)

### Why did 30 days become 14?

Northbank pays its subcontractors every fortnight. In the **shared workspace**, an editor [proposes a 14-day payment period](docs/requirements/drafting.md#doc-018) and cites the project brief. Colleagues can preview the change in the contract before an editor confirms it.

![Revision 2 gives the client 30 days to pay. Revision 3 gives 14 days and records the proposal, the reason for the change and the project brief](docs/assets/payment-terms.png)

The comparison shows that acceptance still starts the payment period. The [reason for the change](docs/requirements/drafting.md#doc-019) stays in the workspace when you export the client copy.

## Try Crossclause

Use fictional contracts while Crossclause is in preview. Both the demo and the shared workspace run without an AI model.

<a id="editor-demo"></a>
### Local editor demo

Use **Node.js 26** and **pnpm 12.29.0** in a fresh checkout of `main`. Leave the server environment settings unset.

```sh
git clone https://github.com/Antonio112009/crossclause.git
cd crossclause
pnpm install --frozen-lockfile --ignore-scripts --ignore-pnpmfile
pnpm dev
```

Open [the editor](http://127.0.0.1:3000) to try the reference inspector and link map without an account or database. The demo saves your draft and named versions in this browser.

To compare two versions locally, choose **Versions**, name the original and select **Save version**. Return to the draft and change **30 days** to **14 days** in clause 4. Reopen **Versions** and expand **Fees and payment**. The shared workspace adds proposals and the decision history shown above.

<a id="shared-workspace"></a>
### Shared workspace on your own server

Follow the [Docker Compose guide](docs/guides/hosting.md) to build from source, start PostgreSQL and create the first owner. To run the [published alpha](docs/guides/hosting.md#published-release) on Linux `amd64`, use the matching tag, image and migrations.

### What teams can do in the development build

- **Organise work by company.** Keep organisations separate, create projects and invite colleagues to the projects they need.
- **Draft together.** Start with a blank contract or a starter template, edit the same draft and [discuss a clause](docs/requirements/collaboration.md#col-004) in a thread.
- **Check a saved revision.** Find [broken references, empty clauses and unfilled fields](docs/requirements/review.md#rev-002) such as `[[Price]]`. Open each finding against the wording that was checked.
- **Prepare a client copy.** Preview a saved version, download a Word document or print to PDF. Direct PDF downloads require the optional renderer.

With [local document chat](docs/guides/hosting.md#enable-local-document-chat) enabled, editors can ask about saved clauses and checks on their own server. [External model requests](docs/guides/hosting.md#optional-openai-requests) require separate configuration.

## Project status and documentation

The [roadmap](ROADMAP.md#progress) tracks verified behaviour and open work. The [product plan](docs/product.md) describes future milestones, including dispute simulations and negotiation workflows. Crossclause supports professional judgement and cannot certify legal compliance.

| For | Start here |
| --- | --- |
| Authors and reviewers | [Editor trials](docs/editor.md) · [Workspace design](docs/workspace.md) · [Acceptance scenarios](docs/acceptance.md) |
| Operators | [Hosting and recovery](docs/guides/hosting.md) · [Releases](RELEASING.md) · [Changelog](CHANGELOG.md) · [Versioning](VERSIONING.md) |
| Contributors | [Requirements](docs/requirements/README.md) · [Architecture](docs/architecture.md) · [Database](docs/database.md) · [Design system](docs/design-system.md) · [Engineering roadmap](docs/roadmap.md) |

## Contributing

Have a **fictional contract scenario** that exposes a gap? [Open an issue](https://github.com/Antonio112009/crossclause/issues/new) with the relevant clauses, what happened and what you expected to see. Please leave out real contracts, client identities, private correspondence, credentials and confidential legal advice.

Read the [contribution workflow](CONTRIBUTING.md) and [verification guide](docs/verification.md) before proposing changes. To check the requirements catalogue and local links, run `node scripts/check-requirements.mjs` with Node.js 26.

[How decisions are made](GOVERNANCE.md) · [Funding and maintenance](SUSTAINABILITY.md)

## Licence

Crossclause software is licensed under the [GNU Affero General Public License, version 3 only](LICENSE) (`AGPL-3.0-only`). Original documentation is available under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [licensing and attribution](LICENSING.md) for scope, template policy and private client material.

The [contributor agreement discussion draft](CLA.md) is inactive. No signature is required.
