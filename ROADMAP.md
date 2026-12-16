[Crossclause](README.md) / [Requirements](docs/requirements/README.md) / [Engineering plan](docs/roadmap.md)

# Product roadmap

Our first goal is a contract that two people can edit, explain and export confidently on their own server. The next is to make it possible to challenge that contract with the situations the team actually encounters.

![Crossclause delivery sequence from design through independent extensions](docs/assets/roadmap.svg)

**Current phase — design and verification.** The milestones describe intended outcomes. Their order reflects dependencies. Dates will follow evidence from the editor prototype and the first end-to-end trials.

| Stage | What success looks like | Status |
| --- | --- | --- |
| [Design](#design) | Every requirement has an owner in the delivery plan and a way to test it | Specification and verification tools available |
| [M0](#m0) | A team drafts and exports an agreement on its own infrastructure | Planned |
| [M1](#m1) | Reviewers can test a deal, inspect evidence and negotiate revisions | Planned |
| [M2](#m2) | Teams can extend legal coverage and document handling independently | Planned |

<a id="design"></a>
## Now · Prove the editor design

**Available in this repository**

- [x] [Requirements catalogue](docs/requirements/README.md) with stable IDs and acceptance criteria
- [x] [Screen walkthrough](docs/workspace.md) and [design tokens](docs/design-system.md)
- [x] [Technical design](docs/architecture.md) and [data model](docs/database.md)
- [x] [Verification runner](docs/verification.md), local history and milestone gates

**Next experiments**

- [ ] Have two editors replace the same price and reconnect after a network interruption. Keep both versions available for resolution.
- [ ] Move a clause with an open comment, follow a nested definition and undo one author’s change without erasing someone else’s work.
- [ ] Export a branded agreement with tables, footnotes and schedules. Inspect the PDF and DOCX for lost meaning, broken links and private metadata.

The [editor evaluation](docs/editor.md) sets out the candidates, test fixtures and reasons to reject a prototype. The technology choice stays provisional until those trials are recorded.

<a id="m0"></a>
## M0 · Draft locally

**Target demonstration:** An owner creates two isolated companies. A colleague joins one project, drafts a services agreement, resolves a conflicting edit and exports an approved revision.

| Area | Planned outcome |
| --- | --- |
| Organisation | Self-hosted installation, project permissions, client records and a recoverable audit trail |
| Writing | Structured clauses, definitions, cross-references, templates, branding and print preview |
| Teamwork | Live editing, discussions, revision history, selective undo and internal notifications |
| Review | Search, rule-based questions, broken-link detection and an explicit approval decision |

**Exit test.** Complete [draft to recovery](docs/acceptance.md#a), [co-editing](docs/acceptance.md#q) and [branded export](docs/acceptance.md#r) without a cloud model. Restore the installation and confirm that the second company’s data is still isolated. Pass the M0 gate.

<a id="m1"></a>
## M1 · Challenge the agreement

**Target demonstration:** A client returns a revised contract. The author can explain what changed, test a dispute from both sides and prepare a response grounded in the right version.

- [ ] Compare returned changes with the sent snapshot, earlier promises and company policy.
- [ ] Ask **What If**, run **Attack My Contract** and replay a saved scenario after an edit.
- [ ] Trace a legal finding to a dated source for England and Wales. Show uncertainty when coverage is incomplete.
- [ ] Inspect each AI action, the context it used and its cost. Give external tools scoped access through MCP.
- [ ] Prepare a counterproposal and a dated consolidated view of amendments.

**Exit test.** Run the full [acceptance suite](docs/acceptance.md), including isolation, incomplete evidence, budget limits and [independent quality assessment](docs/acceptance.md#f). Pass the cumulative M1 gate before a real-data pilot.

<a id="m2"></a>
## M2 · Extend coverage

**Target demonstration:** A team can add a capability independently and still use the core drafting workspace if that extension is disabled.

| Extension | Evidence needed before adoption |
| --- | --- |
| Additional jurisdictions | Local review, dated sources and test cases that prevent rules leaking between jurisdictions |
| Scanned documents | Clear uncertainty markers and human confirmation of ambiguous text and figures |
| Semantic search | A measured improvement on paraphrased queries while preserving access boundaries |
| Executable plugins | Enforced permissions, resource limits and failure containment |

## How to read progress

Product milestones describe outcomes. The [engineering plan](docs/roadmap.md) assigns each requirement to a work package. The [verification workflow](docs/verification.md) checks current evidence against the exact requirement text. A passed documentation check alone never marks a product feature complete.

The current scope excludes a public client portal, electronic signing, a signed-original archive and an obligations calendar. See [product boundaries](docs/product.md) for the reasoning and assumptions.

[Back to Crossclause](README.md) · [Propose a change](CONTRIBUTING.md)
