![Crossclause — two clauses give the same payment different deadlines](docs/assets/crossclause.svg)

# Crossclause

<!-- progress:start -->
[![Verification](https://img.shields.io/github/actions/workflow/status/Antonio112009/crossclause/verify.yml?branch=main&label=checks&logo=githubactions&logoColor=white)](https://github.com/Antonio112009/crossclause/actions/workflows/verify.yml) [![Verified requirements: 69 of 157](https://img.shields.io/badge/verified-69%20of%20157-315d9d)](ROADMAP.md#progress) [![Licence: AGPL-3.0-only](https://img.shields.io/badge/licence-AGPL--3.0--only-183765)](LICENSE) [![Node.js 26](https://img.shields.io/badge/Node.js-26-367642?logo=nodedotjs&logoColor=white)](docs/verification.md) [![Last commit](https://img.shields.io/github/last-commit/Antonio112009/crossclause?color=315d9d)](https://github.com/Antonio112009/crossclause/commits/main/)
<!-- progress:end -->

A self-hosted workspace for people who draft, negotiate and review commercial contracts across multiple companies.

[Product roadmap](ROADMAP.md) · [Releases](https://github.com/Antonio112009/crossclause/releases) · [Changelog](CHANGELOG.md) · [Versioning](VERSIONING.md) · [Workspace walkthrough](docs/workspace.md) · [Requirements](docs/requirements/README.md) · [Sustainability](SUSTAINABILITY.md) · [Contributing](CONTRIBUTING.md)

The first public alpha runs on a self-hosted Linux server using the published Docker image. Try fictional contracts while the [milestone checks](ROADMAP.md#progress) are in progress. [Install the alpha with Docker Compose](docs/guides/hosting.md#published-release).

## Try Crossclause

### Shared workspace on your own server

Follow the [Docker Compose guide](docs/guides/hosting.md) to start the workspace, run migrations and provision the first owner. Sign in, choose **Set up later**, then **Create trial organisation** to explore with a password. The organisation created during provisioning requires a second factor. An owner who has enrolled can manage the trial organisation’s policy in **Security**.

Create a project and open a contract from a starter template or a blank draft. The outline places you at a clause. Select a cross-reference to read the linked text alongside the draft. Save a named revision, compare it with another revision and open its client preview to download Word or save a PDF from the browser’s print dialog. A colleague with project access can follow an internal link and collaborate on the working draft.

### Local editor demo

Use Node.js 26 and pnpm 12.29.0 from the repository root.

```sh
pnpm install --frozen-lockfile --ignore-scripts --ignore-pnpmfile
pnpm dev
```

Open [the local editor](http://127.0.0.1:3000) without identity services configured. The fictional Services Agreement lets you try clause navigation and reference inspection straight away. Its edits stay in your browser. [Editor trial](docs/editor.md)

## Why we started Crossclause

A client asks for 14-day payment terms. You update the schedule, but the main agreement still says 30 days. A month later, someone asks which deadline applies. The answer depends on what the schedule covers, which document takes priority and what the parties actually agreed.

That small edit captures the problem we want to solve. When you draft for several companies, the reasoning behind a clause can be spread across a previous agreement, a project brief, an email and a colleague’s memory. Copying good wording is easy. Knowing whether it still fits the deal is harder.

We want the person drafting a contract to be able to answer three questions without losing their place in the document.

- **Where did this wording come from?** Follow it to an approved example, a negotiation decision or a dated source.
- **What else changes if I edit it?** Trace definitions, obligations, exceptions and schedules that depend on the wording.
- **What happens if the deal goes wrong?** Test a concrete situation from both parties’ perspectives and see what the text leaves unanswered.

We are publishing the design early so practitioners and developers can challenge the assumptions while the workflows are still easy to change.

## A contract review in practice

Consider a supplier who gets paid after the client accepts the work. The draft gives the client five business days to inspect delivery.

> **What if the client never replies?**

In a draft where payment depends on acceptance, the local drafting questions ask how long the client has to inspect. After an editor records the period, the next question asks what should happen if the client says nothing. The answer stays in the internal drafting panel until an editor chooses how to use it. The roadmap adds sourced comparisons and dispute replays to this workflow.

| Step | What the author would see |
| --- | --- |
| [Draft](docs/requirements/assistant.md#ast-002) | A guided interview, an editable template or a blank document. Unanswered questions stay visible. |
| [Inspect](docs/requirements/connections.md#lnk-007) | The linked definition or schedule opens beside the clause. Back returns to the original passage. |
| [Challenge](docs/requirements/scenarios.md#sim-001) | Each side argues its interpretation. A reviewer identifies missing evidence and possible compromises. |
| [Revise](docs/requirements/scenarios.md#sim-005) | The change highlights affected scenarios. The author can see the estimated cost before rerunning them. |
| [Negotiate](docs/requirements/negotiation.md#neg-001) | Returned edits are compared with the exact revision sent to the client, even if the team has moved on. |
| [Export](docs/requirements/drafting.md#doc-006) | The client receives a clean DOCX or PDF through the author’s chosen channel. Private discussions stay in the workspace. |

[Follow this example through the acceptance criteria →](docs/acceptance.md#g)

## Principles behind the design

**Keep the draft usable without a model.** The first milestone covers editing, collaboration, structural checks, search and export on your own server. Optional [document chat](docs/guides/hosting.md#optional-openai-requests) supports task-specific models, reasoning depth and private history. Owners control which connections and data are permitted and can inspect estimated costs without reading private conversations.

**Keep organisations separate by default.** Managing two companies should not silently give one access to the other’s agreements. Reusing material across organisations requires permission on both sides. [Sharing rules](docs/requirements/workspace.md#org-006)

**Show the basis of every finding.** An internal policy, a commercial concession and a legal requirement carry different weight. The initial legal research covers B2B services under the law of England and Wales. Other jurisdictions need independently reviewed packs. [Legal sources and scope](docs/requirements/evidence.md)

**Leave decisions with people.** A reviewer should be able to inspect a citation, disagree with an assessment, accept a risk or reverse an edit. Crossclause is intended to support professional judgement. It cannot certify compliance or predict a court outcome.

## Roadmap

![Delivery sequence from specification to a local workspace, assisted review and extensions](docs/assets/roadmap.svg)

The first practical goal is straightforward. Two people should be able to draft together, resolve a conflicting change, follow a reference and export the same approved revision without sending the contract to a model.

[See verified requirements by package](ROADMAP.md#progress) · [Explore milestones and release criteria](ROADMAP.md) · [See the engineering work packages](docs/roadmap.md)

## What you can run today

Use **Node.js 26** from the repository root. The requirements tracker runs without installing the application dependencies.

```sh
node scripts/check-requirements.mjs
node --test scripts/tests/*.test.mjs
node scripts/verify-cycle.mjs
```

The first command validates the catalogue, local links and milestone assignments. The second tests the verification tooling. The last creates a local report in `.verification/latest.md` and a JSON record for automation.

A successful development cycle can still list untested features. To check whether the first milestone is ready, run `node scripts/verify-cycle.mjs --gate M0`. The gate reports which M0 criteria still need evidence. [How verification works](docs/verification.md)

## Explore the project

| If you are interested in… | Start here |
| --- | --- |
| Product decisions and boundaries | [Scope](docs/product.md) · [Screen map](docs/workspace.md) · [Design system](docs/design-system.md) |
| The contract editor | [Editor evaluation](docs/editor.md) · [Templates](docs/requirements/templates.md) · [Live collaboration](docs/requirements/collaboration.md) |
| Engineering | [System architecture](docs/architecture.md) · [PostgreSQL design](docs/database.md) · [Acceptance scenarios](docs/acceptance.md) |
| AI and integrations | [Model costs](docs/requirements/models.md) · [MCP permissions](docs/requirements/integrations.md#api-011) · [Draft client guide](docs/guides/clients.md) |
| Running your own installation | [Docker Compose setup](docs/guides/hosting.md) · [Operational requirements](docs/requirements/operations.md) |

## Help shape Crossclause

The most useful feedback right now is a **fictional contract scenario** that exposes a gap. Open an issue describing the relevant clauses, the event, what you would expect the workspace to show and which question remains unanswered. Reference an existing [requirement ID](docs/requirements/README.md) where possible.

Please keep actual contracts, client identities, private correspondence, credentials and confidential legal advice out of public issues and pull requests. Read the [contribution workflow](CONTRIBUTING.md) before proposing a change.

## Funding and stewardship

We want teams to run Crossclause on their own infrastructure and contributors to be able to earn a living around it. Managed hosting, support and paid maintenance are possible funding routes. Read [how funding could work](SUSTAINABILITY.md) and [how decisions are made](GOVERNANCE.md).

## Licence

Crossclause software is licensed under the [GNU Affero General Public License, version 3 only](LICENSE) (`AGPL-3.0-only`). Original documentation is available under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [licensing and attribution](LICENSING.md) for scope, template policy and private client material.

The [contributor agreement discussion draft](CLA.md) is inactive. No signature is required.
