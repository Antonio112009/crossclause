[Home](../../README.md) / [Plan](../product.md) / [Contributing](../../CONTRIBUTING.md)

# Requirements index

Each section owns its requirements. Every action has an ID, milestone, status and acceptance criteria. Search by ID, for example `rg 'REV-005'`.

| ID | Section | Question |
| --- | --- | --- |
| ORG | [Organisations and access](workspace.md) | Who can see a project and its material? |
| COL | [Team collaboration](collaboration.md) | How do users share links, co-edit, discuss and receive alerts? |
| DOC | [Contracts and revisions](drafting.md) | How do authors draft, edit and approve text? |
| TPL | [Templates and presentation](templates.md) | How are structure and branding reused? |
| LNK | [Links and library](connections.md) | Which passages depend on a clause and where was similar wording used? |
| LAW | [Law and sources](evidence.md) | What supports a conclusion and as at what date? |
| AST | [Drafting assistant](assistant.md) | How do interviews, preferences and delegated edits work? |
| REV | [Review](review.md) | What is missing and how might the counterparty respond? |
| SIM | [Scenarios and disputes](scenarios.md) | How do we retest situations and challenge arguments? |
| NEG | [Negotiations](negotiation.md) | How do we handle returned edits and prepare a reply? |
| MDL | [Models and costs](models.md) | Who processes data and what does a run cost? |
| UX | [Interface](interface.md) | How do users customise language, appearance and layout? |
| API | [API, MCP and extensions](integrations.md) | What can external clients do? |
| OPS | [Operations and quality](operations.md) | How do operators control data and verify quality? |

## User journeys

[Explore the proposed screen map and editor layout](../workspace.md)

- **A decision in the editor** — [Return to a revision](review.md#rev-019) → [Quote several passages](assistant.md#ast-006) → [Choose a task in chat](assistant.md#ast-001) → [Compare formulations](review.md#rev-018) → [Apply a set](assistant.md#ast-004) or [hand over a question](review.md#rev-020).
- **Team review** — [Internal link](collaboration.md#col-001) → [Presence](collaboration.md#col-002) → [Co-editing](collaboration.md#col-003) → [Discussion](collaboration.md#col-004) → [Notification Centre](collaboration.md#col-005).
- **Create and customise** — [Starter library](templates.md#tpl-007) → [Brand designer](templates.md#tpl-008) → [Slash commands](interface.md#ux-012).
- **Find and reverse a change** — [Command Centre](interface.md#ux-013) → [AI Actions History](assistant.md#ast-007) → [Selective undo](drafting.md#doc-017).
- **Project to review** — [Folders](workspace.md#org-011) → [Views and pins](workspace.md#org-012) → [Selection actions](interface.md#ux-011) → [Chat sessions](assistant.md#ast-005) → [@ mentions](assistant.md#ast-006) → [Contract Overview](review.md#rev-019).
- **From Home to a clause** — [Company cards](interface.md#ux-005) → [New contract](interface.md#ux-008) → [Outline and thumbnails](interface.md#ux-006) → [Suggestions](interface.md#ux-009) → [Inspector](interface.md#ux-007).
- **Dispute and replay** — [Simulation](scenarios.md#sim-001) → [Company experience](scenarios.md#sim-004) → [Edit impact](scenarios.md#sim-005) → [Budget](models.md#mdl-003).
- **Negotiations** — [Client profile](workspace.md#org-010) → [Incoming changes](negotiation.md#neg-001) → [Reply](negotiation.md#neg-003) → [Rounds](negotiation.md#neg-004) → [Red lines](negotiation.md#neg-005) → [Deal evidence](evidence.md#law-008) → [Deal Consistency](review.md#rev-017) → [Deal Resolution](assistant.md#ast-004) → [History](drafting.md#doc-014) → [Consolidation](drafting.md#doc-016).
- **Legal updates** — [Sources](evidence.md#law-007) → [Affected clauses](evidence.md#law-009) → [Impact](evidence.md#law-010) → [Feedback](evidence.md#law-011).
- **Workspace** — [Tabs](interface.md#ux-003) → [Global search](connections.md#lnk-009) → [Translation](interface.md#ux-002).
- **Client copy** — [Template](templates.md#tpl-001) → [Presentation](templates.md#tpl-002) → [Reading](operations.md#ops-006) → [Preview](drafting.md#doc-009) → [Export](drafting.md#doc-006).
- **Multiple companies** — [Isolation](workspace.md#org-006) → [Clients](workspace.md#org-009) → [Transfer](connections.md#lnk-008) → [MCP access](integrations.md#api-008).
- **AI drafting** — [Interview](assistant.md#ast-002) → [Alignment](review.md#rev-017) → [Balance and options](review.md#rev-018) → [Correction](assistant.md#ast-004).
- **First agreement** — [Organisation](workspace.md#org-001) → [Project](workspace.md#org-003) → [Draft](drafting.md#doc-001) → [Structural checks](review.md#rev-002) → [Approval](drafting.md#doc-005).
- **What If** — [Free-form question](review.md#rev-014) → [Compare variants](review.md#rev-015) → [Saved situations and clauses](review.md#rev-016).
- **Why a clause reads this way** — [Section review](assistant.md#ast-009) → [Proposal](drafting.md#doc-018) → [Rationale](drafting.md#doc-019) → [Checked sources](evidence.md#law-012) → [Open questions](review.md#rev-020) → [Contract set](drafting.md#doc-020).
- **Stress test** — [Drafting prompts](review.md#rev-010) → [Decisions](review.md#rev-011) → [Dispute scenario](review.md#rev-012) → [Recheck](review.md#rev-013).
- **Disputed term** — [Links](connections.md#lnk-001) → [Comparison](review.md#rev-004) → [Source](evidence.md#law-005) → [Decision](review.md#rev-003).
- **Client perspective** — [Profile](workspace.md#org-005) → [Independent review](review.md#rev-006) → [Summary](review.md#rev-007).
- **External agent** — [Data transfer](operations.md#ops-008) → [Connection](integrations.md#api-003) → [Tools](integrations.md#api-011) → [Proposal](integrations.md#api-004).

[Architecture and versions](../architecture.md) · [End-to-end checks](../acceptance.md) · [Hosting](../guides/hosting.md) · [Clients](../guides/clients.md)
