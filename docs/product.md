[Home](../README.md) / [Requirements](requirements/README.md)

# Product scope and delivery plan

The **primary user** can be a sole trader writing their own agreement or a member of a team managing several companies. Both start with a document and can describe what they need in ordinary language. A sole trader can draft, check and export alone. Show handover and approval steps when colleagues or applicable policies require them. Preserve the same evidence of why wording was chosen, which risks remain and what was checked on the decision date.

## Product boundaries

Crossclause is an internal workspace for templates, drafting, negotiation and revision analysis. The project is intended for public release. Installation data stays private. Users choose whether to share feedback.

The current scope excludes a client portal, automatic sending, electronic signing, a dedicated signed-original archive, an obligations calendar and invoicing. Support [external signing records and amendments](requirements/drafting.md#doc-015). Users may import working copies under normal retention rules. Before import, disclose which files will be retained and recommend storing originals externally.

Defer a general tool builder driven by natural language. Users can still describe their requirements for [playbooks](requirements/assistant.md#ast-001) using the existing set of supported operations.

## Pilot hypothesis

Test whether a first-time author can resolve a payment conflict without knowing the names of the tools. Repeat the task with a colleague returning to a revised agreement. Record the first point where each person needs help, whether they can identify who will see the decision and whether they can distinguish a preview from an applied edit.

Check whether showing dependencies, evidence and both parties’ arguments together helps authors edit faster and more accurately. Compare time to resolve a conflict and missed dependencies against manual review on comparable tasks.

## Delivery sequence

The [index](requirements/README.md) links to the milestone assigned to each requirement. The sequence below describes dependencies.

1. **M0 · First complete journey.** Isolation controls, organisation and client profiles, editor, live collaboration, internal notifications, starter templates, visual branding, snapshots, manual links, search, deterministic checks, template questions, audit, DOCX and PDF export and restoration on a clean server. Demonstrate [scenario A](acceptance.md#a) without a model first.
2. **M1 · Reviewed pilot.** Versioned sources and validated rules, import, cross-organisation work, [drafting assistant](requirements/assistant.md), term comparisons, contextual questions, [What If](requirements/review.md#rev-014), disputes, independent perspectives, negotiation, amendments, language editing, models, costs and MCP. Include natural-language commands and AI action history. Complete [scenarios B–S](acceptance.md#b) and specialist assessment before using real contracts in the pilot.
3. **M2 · Extensions.** Add legal packs, scan recognition, semantic search and plugins one module at a time after measuring pilot quality.

## Working assumptions

- Start with B2B services, including master agreements and statements of work. British English is the default for contracts and the interface. Requirements use British English throughout. Russian is supported in the interface and discussions.
- A single multi-user server suffices initially. One person may own several organisations. A counterparty need not have an organisation.
- Pilot legal coverage is England and Wales. Refer consumer, employment and cross-border issues to specialists. See [LAW-001](requirements/evidence.md#law-001) for future jurisdictions.
- Before the pilot choose the legal pack owner, permitted providers, retention periods and an anonymised benchmark. Until then use synthetic data and local processing. Review third-party rights against the [licensing policy](../LICENSING.md) before distributing a release.

## Principal risks

Prioritise accidental cross-company disclosure, confident conclusions from outdated law and silent changes of meaning. Test isolation before search, validate authorities before legal conclusions and compare revisions before applying suggestions.

## Open editor questions

- Should an author be able to [attach](requirements/assistant.md#ast-006) a sample clause or agreement solely to guide [writing style](requirements/review.md#rev-008)? Keep this proposal separate from an [opponent's challenge](requirements/review.md#rev-012).
- Should [client objections](requirements/review.md#rev-006) also be accessible through a separate internal control alongside the clean preview? Which client roles would offer useful perspectives beyond the existing opponent profiles?
- Should an author be able to save a selected [interactive answer](requirements/interface.md#ux-016) as a separately versioned report? Keep conversation history and existing exports independent of this proposal. Do not create a standalone document automatically.
- Must [template import](requirements/templates.md#tpl-003) reproduce Word layout exactly? The proposal imports supported styles with visible differences.
- Should [abbreviations](requirements/drafting.md#doc-010) expand automatically on first use? The current proposal leaves the explanation method to the author.
