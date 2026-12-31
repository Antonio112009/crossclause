[Crossclause](README.md) / [Requirements](docs/requirements/README.md) / [Engineering plan](docs/roadmap.md)

# Product roadmap

Our first goal is a contract that two people can edit, explain and export confidently on their own server. The next is to make it possible to challenge that contract with the situations the team actually encounters.

![Crossclause delivery sequence from design through independent extensions](docs/assets/roadmap.svg)

[View the verification checklist ↓](#progress)

**M1 is the current focus.** The [verification checklist](#progress) confirms the M0 requirements for local drafting, collaboration and export. We are now connecting review tools to the wording people are editing. The [workspace walkthrough](docs/workspace.md#one-question) shows the proposed journey from a question about a clause to a decision. The M1 pilot still depends on end-to-end acceptance and independent assessment.

| Stage | What success looks like | Status |
| --- | --- | --- |
| [Design](#design) | Every requirement has an owner in the delivery plan and a way to test it | Specification and verification tools available |
| [M0](#m0) | A team drafts and exports an agreement on its own infrastructure | [Track progress](#progress) |
| [M1](#m1) | Reviewers can test a deal, inspect evidence and negotiate revisions | [Track progress](#progress) |
| [M2](#m2) | Teams can extend legal coverage and document handling independently | [Track progress](#progress) |

<a id="design"></a>
## Editor trials and progress

**Available in this repository**

- [Requirements catalogue](docs/requirements/README.md) with stable IDs and acceptance criteria
- [Screen walkthrough](docs/workspace.md) and [design tokens](docs/design-system.md)
- [Technical design](docs/architecture.md) and [data model](docs/database.md)
- [Verification runner](docs/verification.md), local history and milestone gates

**Recorded trials**

- Two editors changed the same price while one was offline. The editor presented both versions and saved the chosen result. [Co-editing evidence](docs/requirements/collaboration.md#col-003).
- A clause kept its discussion through a concurrent move and edit. Undo restored the earlier order and retained the other author’s wording. [Co-editing scenario](docs/acceptance.md#q).
- A self-hosted restart reopened the same draft, completed a queued check and restored its result from an isolated backup. [Deployment verification](docs/verification.md).

The [editor evaluation](docs/editor.md) records the prototype trials and the M0 implementation. The [branded-export scenario](docs/acceptance.md#r) tracks the complete preview, DOCX and PDF demonstration.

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

- Compare returned changes with the sent snapshot, earlier promises and company policy.
- Ask **What If**, run **Attack My Contract** and replay a saved scenario after an edit.
- Trace a legal finding to a dated source for England and Wales. Show uncertainty when coverage is incomplete.
- Inspect each AI action, the context it used and its cost. Give external tools scoped access through MCP.
- Prepare a counterproposal and a dated consolidated view of amendments.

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

<a id="progress"></a>
## Verified requirements

Expand a work package to inspect individual checks. Ticks follow the [evidence rules](docs/verification.md). The [latest workflow run](https://github.com/Antonio112009/crossclause/actions/workflows/verify.yml) checks this committed snapshot.

<!-- progress:start -->
**69 of 157 requirements verified.**

| Milestone | Confirmed | Open |
| --- | ---: | ---: |
| M0 | 68 / 68 | 0 |
| M1 | 1 / 85 | 84 |
| M2 | 0 / 4 | 4 |

<details>
<summary>M0 · A · Installation and identity — 10/10 ✓</summary>

- [x] [OPS-001](docs/requirements/operations.md#ops-001) Self-host the service · `verified` · `passed`
- [x] [OPS-002](docs/requirements/operations.md#ops-002) Protect data · `verified` · `passed`
- [x] [OPS-003](docs/requirements/operations.md#ops-003) Keep an audit trail · `verified` · `passed`
- [x] [OPS-004](docs/requirements/operations.md#ops-004) Restore an installation · `verified` · `passed`
- [x] [OPS-005](docs/requirements/operations.md#ops-005) Manage retention · `verified` · `passed`
- [x] [ORG-001](docs/requirements/workspace.md#org-001) Create and switch organisations · `verified` · `passed`
- [x] [ORG-002](docs/requirements/workspace.md#org-002) Manage membership and permissions · `verified` · `passed`
- [x] [ORG-003](docs/requirements/workspace.md#org-003) Organise project material · `verified` · `passed`
- [x] [ORG-004](docs/requirements/workspace.md#org-004) Enforce access boundaries · `verified` · `passed`
- [x] [ORG-006](docs/requirements/workspace.md#org-006) Control organisation isolation · `verified` · `passed`

</details>

<details>
<summary>M0 · B · Workspace — 14/14 ✓</summary>

- [x] [OPS-006](docs/requirements/operations.md#ops-006) Support comfortable reading · `verified` · `passed`
- [x] [ORG-007](docs/requirements/workspace.md#org-007) Maintain company details · `verified` · `passed`
- [x] [ORG-009](docs/requirements/workspace.md#org-009) Reuse client records · `verified` · `passed`
- [x] [ORG-011](docs/requirements/workspace.md#org-011) Organise documents in nested project folders · `verified` · `passed`
- [x] [ORG-012](docs/requirements/workspace.md#org-012) Browse, favourite and pin documents · `verified` · `passed`
- [x] [UX-001](docs/requirements/interface.md#ux-001) Choose interface language and appearance · `verified` · `passed`
- [x] [UX-003](docs/requirements/interface.md#ux-003) Use tabs and compare documents · `verified` · `passed`
- [x] [UX-004](docs/requirements/interface.md#ux-004) Use shortcuts and the command palette · `verified` · `passed`
- [x] [UX-005](docs/requirements/interface.md#ux-005) Start on a personal Home page · `verified` · `passed`
- [x] [UX-010](docs/requirements/interface.md#ux-010) Keep the contract visually prominent · `verified` · `passed`
- [x] [UX-015](docs/requirements/interface.md#ux-015) Choose the sheet appearance while editing · `verified` · `passed`
- [x] [UX-019](docs/requirements/interface.md#ux-019) Move between workspace sections from a side menu · `verified` · `passed`
- [x] [UX-020](docs/requirements/interface.md#ux-020) See what needs attention in an organisation or project · `verified` · `passed`
- [x] [UX-021](docs/requirements/interface.md#ux-021) Jump to a project, contract or section · `verified` · `passed`

</details>

<details>
<summary>M0 · C · Document core — 15/15 ✓</summary>

- [x] [DOC-001](docs/requirements/drafting.md#doc-001) Start a draft · `verified` · `passed`
- [x] [DOC-002](docs/requirements/drafting.md#doc-002) Edit structure · `verified` · `passed`
- [x] [DOC-003](docs/requirements/drafting.md#doc-003) Save without losing work · `verified` · `passed`
- [x] [DOC-004](docs/requirements/drafting.md#doc-004) Compare and restore snapshots · `verified` · `passed`
- [x] [DOC-010](docs/requirements/drafting.md#doc-010) Explain terms and abbreviations · `verified` · `passed`
- [x] [DOC-011](docs/requirements/drafting.md#doc-011) Duplicate a contract · `verified` · `passed`
- [x] [DOC-012](docs/requirements/drafting.md#doc-012) Switch document views · `verified` · `passed`
- [x] [DOC-014](docs/requirements/drafting.md#doc-014) Trace authorship and label versions · `verified` · `passed`
- [x] [DOC-017](docs/requirements/drafting.md#doc-017) Undo an individual change safely · `verified` · `passed`
- [x] [LAW-001](docs/requirements/evidence.md#law-001) Set the scope of analysis · `verified` · `passed`
- [x] [UX-006](docs/requirements/interface.md#ux-006) Navigate the editor from the left · `verified` · `passed`
- [x] [UX-007](docs/requirements/interface.md#ux-007) Inspect references alongside work in progress · `verified` · `passed`
- [x] [UX-008](docs/requirements/interface.md#ux-008) Choose how to start a contract · `verified` · `passed`
- [x] [UX-012](docs/requirements/interface.md#ux-012) Insert structured content with slash commands · `verified` · `passed`
- [x] [UX-014](docs/requirements/interface.md#ux-014) Work from one editor toolbar, menus and a status bar · `verified` · `passed`

</details>

<details>
<summary>M0 · D · Collaboration — 6/6 ✓</summary>

- [x] [COL-001](docs/requirements/collaboration.md#col-001) Share an internal document link · `verified` · `passed`
- [x] [COL-002](docs/requirements/collaboration.md#col-002) See who is working in the document · `verified` · `passed`
- [x] [COL-003](docs/requirements/collaboration.md#col-003) Co-edit a shared draft · `verified` · `passed`
- [x] [COL-004](docs/requirements/collaboration.md#col-004) Discuss clauses in threads · `verified` · `passed`
- [x] [COL-005](docs/requirements/collaboration.md#col-005) Use the in-app Notification Centre · `verified` · `passed`
- [x] [DOC-013](docs/requirements/drafting.md#doc-013) Flag text for colleagues · `verified` · `passed`

</details>

<details>
<summary>M0 · E · Templates and rendering — 7/7 ✓</summary>

- [x] [DOC-006](docs/requirements/drafting.md#doc-006) Export a contract and report · `verified` · `passed`
- [x] [DOC-009](docs/requirements/drafting.md#doc-009) Preview layout while drafting · `verified` · `passed`
- [x] [TPL-001](docs/requirements/templates.md#tpl-001) Create and choose a contract template · `verified` · `passed`
- [x] [TPL-002](docs/requirements/templates.md#tpl-002) Separate presentation from content · `verified` · `passed`
- [x] [TPL-004](docs/requirements/templates.md#tpl-004) Insert contract variables · `verified` · `passed`
- [x] [TPL-007](docs/requirements/templates.md#tpl-007) Browse the bundled starter library · `verified` · `passed`
- [x] [TPL-008](docs/requirements/templates.md#tpl-008) Design document branding visually · `verified` · `passed`

</details>

<details>
<summary>M0 · F · Local review and search — 16/16 ✓</summary>

- [x] [DOC-005](docs/requirements/drafting.md#doc-005) Approve a revision · `verified` · `passed`
- [x] [DOC-015](docs/requirements/drafting.md#doc-015) Record external signing · `verified` · `passed`
- [x] [DOC-018](docs/requirements/drafting.md#doc-018) Propose clause changes for decision · `verified` · `passed`
- [x] [DOC-019](docs/requirements/drafting.md#doc-019) Keep a rationale history for each clause · `verified` · `passed`
- [x] [LNK-001](docs/requirements/connections.md#lnk-001) Trace dependencies · `verified` · `passed`
- [x] [LNK-002](docs/requirements/connections.md#lnk-002) Assess the impact of an edit · `verified` · `passed`
- [x] [LNK-003](docs/requirements/connections.md#lnk-003) Find comparable clauses · `verified` · `passed`
- [x] [LNK-007](docs/requirements/connections.md#lnk-007) Inspect references without losing position · `verified` · `passed`
- [x] [LNK-009](docs/requirements/connections.md#lnk-009) Search the workspace · `verified` · `passed`
- [x] [LNK-010](docs/requirements/connections.md#lnk-010) Review the impact before moving a clause · `verified` · `passed`
- [x] [OPS-007](docs/requirements/operations.md#ops-007) Measure performance · `verified` · `passed`
- [x] [REV-001](docs/requirements/review.md#rev-001) Run checks · `verified` · `passed`
- [x] [REV-002](docs/requirements/review.md#rev-002) Check integrity · `verified` · `passed`
- [x] [REV-003](docs/requirements/review.md#rev-003) Triage findings · `verified` · `passed`
- [x] [REV-010](docs/requirements/review.md#rev-010) Ask proactive drafting questions · `verified` · `passed`
- [x] [REV-011](docs/requirements/review.md#rev-011) Turn answers into decisions · `verified` · `passed`

</details>

<details>
<summary>M1 · G · Data boundaries and profiles — 1/9</summary>

- [ ] [API-010](docs/requirements/integrations.md#api-010) Populate Companies House details · `draft` · `untested`
- [ ] [LNK-004](docs/requirements/connections.md#lnk-004) Curate reusable wording · `draft` · `untested`
- [ ] [LNK-008](docs/requirements/connections.md#lnk-008) Search and transfer across organisations · `draft` · `partial`
- [ ] [OPS-008](docs/requirements/operations.md#ops-008) Control external processing · `draft` · `partial`
- [ ] [OPS-009](docs/requirements/operations.md#ops-009) Handle untrusted data · `draft` · `untested`
- [ ] [ORG-005](docs/requirements/workspace.md#org-005) Describe the parties · `draft` · `partial`
- [ ] [ORG-008](docs/requirements/workspace.md#org-008) Link parent companies and subsidiaries · `draft` · `untested`
- [ ] [ORG-010](docs/requirements/workspace.md#org-010) Build an evidence-based client profile · `draft` · `untested`
- [x] [UX-017](docs/requirements/interface.md#ux-017) Keep several projects open in parallel tabs · `verified` · `passed`

</details>

<details>
<summary>M1 · H · Model services — 0/12</summary>

- [ ] [API-009](docs/requirements/integrations.md#api-009) Share agent activity between the app and MCP · `draft` · `untested`
- [ ] [AST-001](docs/requirements/assistant.md#ast-001) Ask, suggest and draft within any session · `draft` · `partial`
- [ ] [AST-003](docs/requirements/assistant.md#ast-003) Manage memory · `draft` · `partial`
- [ ] [AST-005](docs/requirements/assistant.md#ast-005) Resume or start scoped chat sessions · `draft` · `partial`
- [ ] [AST-006](docs/requirements/assistant.md#ast-006) Mention sources with @ · `draft` · `untested`
- [ ] [AST-007](docs/requirements/assistant.md#ast-007) Inspect and reverse AI actions · `draft` · `untested`
- [ ] [MDL-001](docs/requirements/models.md#mdl-001) Connect providers and discover models · `draft` · `partial`
- [ ] [MDL-002](docs/requirements/models.md#mdl-002) Select default and task-specific models · `draft` · `partial`
- [ ] [MDL-003](docs/requirements/models.md#mdl-003) Estimate and limit spending · `draft` · `partial`
- [ ] [MDL-004](docs/requirements/models.md#mdl-004) Inspect consumption · `draft` · `partial`
- [ ] [UX-016](docs/requirements/interface.md#ux-016) Switch the right panel between clause tools and chat · `draft` · `partial`
- [ ] [UX-018](docs/requirements/interface.md#ux-018) Dictate messages and decisions · `draft` · `untested`

</details>

<details>
<summary>M1 · I · Legal evidence — 0/10</summary>

- [ ] [LAW-002](docs/requirements/evidence.md#law-002) Register a source · `draft` · `partial`
- [ ] [LAW-003](docs/requirements/evidence.md#law-003) Validate and publish a rule · `draft` · `untested`
- [ ] [LAW-004](docs/requirements/evidence.md#law-004) Refresh the collection · `draft` · `untested`
- [ ] [LAW-005](docs/requirements/evidence.md#law-005) Provide verifiable citations · `draft` · `partial`
- [ ] [LAW-007](docs/requirements/evidence.md#law-007) Configure sources independently · `draft` · `partial`
- [ ] [LAW-008](docs/requirements/evidence.md#law-008) Collect transaction evidence · `draft` · `partial`
- [ ] [LAW-009](docs/requirements/evidence.md#law-009) Notify users of potential legal changes · `draft` · `untested`
- [ ] [LAW-010](docs/requirements/evidence.md#law-010) Assess implications and prepare updates · `draft` · `untested`
- [ ] [LAW-011](docs/requirements/evidence.md#law-011) Collect lawyer and user feedback · `draft` · `untested`
- [ ] [LAW-012](docs/requirements/evidence.md#law-012) Record how each source was checked · `draft` · `untested`

</details>

<details>
<summary>M1 · J · Import and adaptive drafting — 0/5</summary>

- [ ] [AST-002](docs/requirements/assistant.md#ast-002) Create a contract by interview · `draft` · `untested`
- [ ] [DOC-007](docs/requirements/drafting.md#doc-007) Import an existing agreement · `draft` · `untested`
- [ ] [TPL-003](docs/requirements/templates.md#tpl-003) Import a Word template · `draft` · `untested`
- [ ] [TPL-005](docs/requirements/templates.md#tpl-005) Calculate amounts and validate instalments · `draft` · `untested`
- [ ] [TPL-006](docs/requirements/templates.md#tpl-006) Adapt sections to answers · `draft` · `untested`

</details>

<details>
<summary>M1 · K · Contextual review — 0/22</summary>

- [ ] [AST-004](docs/requirements/assistant.md#ast-004) Resolve contradictions on instruction · `draft` · `partial`
- [ ] [AST-008](docs/requirements/assistant.md#ast-008) Turn discussion into proposals and rationale · `draft` · `untested`
- [ ] [AST-009](docs/requirements/assistant.md#ast-009) Review a contract section by section · `draft` · `untested`
- [ ] [LNK-005](docs/requirements/connections.md#lnk-005) Explore the link map · `draft` · `untested`
- [ ] [LNK-011](docs/requirements/connections.md#lnk-011) Track references between contracts · `draft` · `partial`
- [ ] [LNK-012](docs/requirements/connections.md#lnk-012) Explore reference chains on a link map · `draft` · `partial`
- [ ] [LNK-013](docs/requirements/connections.md#lnk-013) Mark wording that depends on another clause · `draft` · `partial`
- [ ] [LNK-014](docs/requirements/connections.md#lnk-014) Identify a clause by a short ID · `draft` · `partial`
- [ ] [REV-004](docs/requirements/review.md#rev-004) Compare obligations · `draft` · `partial`
- [ ] [REV-005](docs/requirements/review.md#rev-005) Assess completeness · `draft` · `untested`
- [ ] [REV-006](docs/requirements/review.md#rev-006) Review independently · `draft` · `untested`
- [ ] [REV-007](docs/requirements/review.md#rev-007) Summarise the agreement · `draft` · `untested`
- [ ] [REV-008](docs/requirements/review.md#rev-008) Edit language · `draft` · `untested`
- [ ] [REV-009](docs/requirements/review.md#rev-009) Compare company policy and deal terms · `draft` · `untested`
- [ ] [REV-017](docs/requirements/review.md#rev-017) Check alignment with earlier agreements · `draft` · `partial`
- [ ] [REV-018](docs/requirements/review.md#rev-018) Assess balance and compare alternatives · `draft` · `partial`
- [ ] [REV-019](docs/requirements/review.md#rev-019) Inspect a revision in Contract Overview · `draft` · `untested`
- [ ] [REV-020](docs/requirements/review.md#rev-020) Track open questions with triggers · `draft` · `untested`
- [ ] [UX-002](docs/requirements/interface.md#ux-002) Discuss and translate independently of document language · `draft` · `untested`
- [ ] [UX-009](docs/requirements/interface.md#ux-009) Explain suggestions in context · `draft` · `partial`
- [ ] [UX-011](docs/requirements/interface.md#ux-011) Act on selected wording · `draft` · `untested`
- [ ] [UX-013](docs/requirements/interface.md#ux-013) Use natural language in the Command Centre · `draft` · `untested`

</details>

<details>
<summary>M1 · L · Scenarios — 0/11</summary>

- [ ] [REV-012](docs/requirements/review.md#rev-012) Attack My Contract · `draft` · `partial`
- [ ] [REV-013](docs/requirements/review.md#rev-013) Clarify contextual risks and replay scenarios · `draft` · `partial`
- [ ] [REV-014](docs/requirements/review.md#rev-014) Ask What If · `draft` · `untested`
- [ ] [REV-015](docs/requirements/review.md#rev-015) Change one assumption in conversation · `draft` · `untested`
- [ ] [REV-016](docs/requirements/review.md#rev-016) Map scenario coverage · `draft` · `partial`
- [ ] [SIM-001](docs/requirements/scenarios.md#sim-001) Simulate multiple rounds · `draft` · `partial`
- [ ] [SIM-002](docs/requirements/scenarios.md#sim-002) Assess both positions · `draft` · `partial`
- [ ] [SIM-003](docs/requirements/scenarios.md#sim-003) Run a scenario collection · `draft` · `partial`
- [ ] [SIM-004](docs/requirements/scenarios.md#sim-004) Turn experience into future checks · `draft` · `partial`
- [ ] [SIM-005](docs/requirements/scenarios.md#sim-005) Identify affected scenarios · `draft` · `partial`
- [ ] [SIM-006](docs/requirements/scenarios.md#sim-006) Choose manual or automatic reruns · `draft` · `partial`

</details>

<details>
<summary>M1 · M · Negotiations — 0/7</summary>

- [ ] [DOC-016](docs/requirements/drafting.md#doc-016) Consolidate amendments as at a date · `draft` · `untested`
- [ ] [DOC-020](docs/requirements/drafting.md#doc-020) Follow versions across a contract set · `draft` · `untested`
- [ ] [NEG-001](docs/requirements/negotiation.md#neg-001) Record the sent version and receive a response · `draft` · `partial`
- [ ] [NEG-002](docs/requirements/negotiation.md#neg-002) Assess client changes · `draft` · `partial`
- [ ] [NEG-003](docs/requirements/negotiation.md#neg-003) Prepare a counterproposal and reply · `draft` · `partial`
- [ ] [NEG-004](docs/requirements/negotiation.md#neg-004) Keep the negotiation history of an agreement · `draft` · `partial`
- [ ] [NEG-005](docs/requirements/negotiation.md#neg-005) Check the negotiating position against company red lines · `draft` · `partial`

</details>

<details>
<summary>M1 · N · External tools — 0/9</summary>

- [ ] [API-001](docs/requirements/integrations.md#api-001) Provide a versioned API · `draft` · `untested`
- [ ] [API-002](docs/requirements/integrations.md#api-002) Expose read-only MCP tools · `draft` · `untested`
- [ ] [API-003](docs/requirements/integrations.md#api-003) Manage connections · `draft` · `untested`
- [ ] [API-004](docs/requirements/integrations.md#api-004) Propose external edits · `draft` · `untested`
- [ ] [API-005](docs/requirements/integrations.md#api-005) Search concurrently · `draft` · `untested`
- [ ] [API-006](docs/requirements/integrations.md#api-006) Install a skill · `draft` · `untested`
- [ ] [API-008](docs/requirements/integrations.md#api-008) Scope MCP connections · `draft` · `untested`
- [ ] [API-011](docs/requirements/integrations.md#api-011) Configure individual MCP tools · `draft` · `untested`
- [ ] [API-012](docs/requirements/integrations.md#api-012) Perform work through MCP · `draft` · `untested`

</details>

<details>
<summary>M2 · O · Additional jurisdictions — 0/1</summary>

- [ ] [LAW-006](docs/requirements/evidence.md#law-006) Add a jurisdiction · `draft` · `untested`

</details>

<details>
<summary>M2 · P · OCR — 0/1</summary>

- [ ] [DOC-008](docs/requirements/drafting.md#doc-008) Recognise scanned contracts · `draft` · `untested`

</details>

<details>
<summary>M2 · Q · Semantic search — 0/1</summary>

- [ ] [LNK-006](docs/requirements/connections.md#lnk-006) Search by meaning · `draft` · `untested`

</details>

<details>
<summary>M2 · R · Executable plugins — 0/1</summary>

- [ ] [API-007](docs/requirements/integrations.md#api-007) Isolate plugins · `draft` · `untested`

</details>
<!-- progress:end -->

## How to read progress

Product milestones describe outcomes. The [engineering plan](docs/roadmap.md) assigns each requirement to a work package. The [verification workflow](docs/verification.md) checks current evidence against the exact requirement text. A passed documentation check alone never marks a product feature complete.

The current scope excludes a public client portal, electronic signing, a signed-original archive and an obligations calendar. See [product boundaries](docs/product.md) for the reasoning and assumptions.

[Back to Crossclause](README.md) · [Propose a change](CONTRIBUTING.md)
