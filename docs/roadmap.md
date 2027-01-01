[Home](../README.md) / [Product roadmap](../ROADMAP.md) / [Requirements](requirements/README.md) / [Verification](verification.md)

# Implementation roadmap

This is a dependency plan for the [product milestones](product.md). Each active ID belongs to one delivery package. Status and evidence come from the [verification cycle](verification.md). The numerical ranges below are inclusive and scoped to their prefix.

## Before feature work

1. **Editor feasibility.** Run the [editor evaluation](editor.md) against the difficult co-editing and export fixtures. Record rendering differences, licence decisions and unresolved issues.
2. **Shared contracts.** Agree the [data model](database.md), access context, revision envelope, synthetic two-company fixture, failure codes and versioned event schema. Each shared schema has one owner. Pin tested dependency versions.
3. **UI validation.** Test the [design system](design-system.md) with the [workspace walkthrough](workspace.md) at desktop and tablet widths. Confirm language expansion, focus order and panel behaviour before freezing layouts.

## Delivery packages

Use the dependency column to schedule independent work. A package can develop against a fixture while its dependencies are in progress. Integrate and verify only after their interfaces are stable.

| Package | Depends on | Owned IDs | Exit demonstration |
| --- | --- | --- | --- |
| A · Installation and identity | Shared contracts | OPS-001–005, ORG-001–004, ORG-006 | Clean self-hosted start, denied access, audit and isolated restore |
| B · Workspace | A | ORG-007, ORG-009, ORG-011–012, UX-001, UX-003–005, UX-010, UX-015, UX-019–021, OPS-006 | Keyboard and touch navigation, profile and folder separation |
| C · Document core | A, editor decision | DOC-001–004, DOC-010–012, DOC-014, DOC-017, UX-006–008, UX-012, UX-014, LAW-001 | Stable identity across edits, snapshot, undo and view changes |
| D · Collaboration | B, C | COL-001–005, DOC-013 | Two editors and one reader complete [Q](acceptance.md#q) |
| E · Templates and rendering | C | TPL-001–002, TPL-004, TPL-007–008, DOC-006, DOC-009 | Reproducible client copies per [R](acceptance.md#r) |
| F · Local review and search | C | LNK-001–003, LNK-007, LNK-009–010, REV-001–003, REV-010–011, DOC-005, DOC-015, DOC-018–019, OPS-007 | Complete [A](acceptance.md#a) with D and E. Benchmark and restore |

**M0 gate.** Complete A–F. Exercise the local portions of [O](acceptance.md#o) with synthetic panel content, then Q and R. Commands requiring later modules stay unavailable. No model or cloud dependency may block the first contract. Run the M0 gate.

| Package | Depends on | Owned IDs | Exit demonstration |
| --- | --- | --- | --- |
| G · Data boundaries and profiles | M0 | OPS-008–009, ORG-005, ORG-008, ORG-010, LNK-004, LNK-008, UX-017, API-010 | Client evidence, safe transfer and withdrawal |
| H · Model services | M0, G processing policy | MDL-001–004, AST-001, AST-003, AST-005–007, UX-016, UX-018, API-009 | Metered, scoped chat with attribution and reversal |
| I · Legal evidence | G | LAW-002–005, LAW-007–012 | Local source changes and impact in [L](acceptance.md#l) |
| J · Import and adaptive drafting | G, H | DOC-007, TPL-003, TPL-005–006, AST-002 | Interview and untrusted import with visible losses |
| K · Contextual review | H, I, J | REV-004–009, REV-017–020, AST-004, AST-008–009, LNK-005, LNK-011–014, UX-002, UX-009, UX-011, UX-013 | Cited findings, contextual actions and bilingual review |
| L · Scenarios | K | REV-012–016, SIM-001–006 | Replays with evidence, partial failure and bounded costs |
| M · Negotiations | J, K | NEG-001–005, DOC-016, DOC-020 | Reconcile returned changes and reconstruct dated terms |
| N · External tools | G, H | API-001–006, API-008, API-011–012 | Integrate each tool after its domain package. Prove restricted grants and revocation |

**M1 gate.** Connect G–N, repeat A–F checks and run [A–S](acceptance.md) in full. Include independent quality review and the M1 gate. Resolve any critical benchmark miss, leakage or unverified deployment before real-data pilot use.

### M1 editor sequence

Use the same [printing agreement](workspace.md#one-question) throughout. These are proposed increments across the packages above. Each has a separate demonstration. Keep direct controls available alongside the chat route.

| Order | Demonstration | Requirements |
| --- | --- | --- |
| 1 | Switch projects, return to the same paragraph and quote several passages in one unsent question | [Navigation](requirements/interface.md#ux-013), [selection](requirements/interface.md#ux-011), [references](requirements/assistant.md#ast-006) |
| 2 | Ask in chat, inspect the suggested model and price, then step through or delegate the review | [Task selection](requirements/assistant.md#ast-001), [chat](requirements/interface.md#ux-016), [routing](requirements/models.md#mdl-002), [costs](requirements/models.md#mdl-004) |
| 3 | Return after a colleague's edit, inspect the difference, assign a question and recheck only affected work | [Overview](requirements/review.md#rev-019), [decisions](requirements/review.md#rev-020) |
| 4 | Follow one dependency at a readable scale, then inspect project summary versions | [Map](requirements/connections.md#lnk-012), [summaries](requirements/connections.md#lnk-005) |
| 5 | Describe the deal by voice or text, populate a template and choose which facts to retain | [Dictation](requirements/interface.md#ux-018), [interview](requirements/assistant.md#ast-002), [memory](requirements/assistant.md#ast-003) |
| 6 | Check each alternative against company limits and accept the chosen set in one revision | [Policy](requirements/review.md#rev-009), [red lines](requirements/negotiation.md#neg-005), [balance and options](requirements/review.md#rev-018), [coordinated edits](requirements/assistant.md#ast-004) |

Run the [integrated walkthrough](acceptance.md#p) before counting the routes as connected. Continue to track the remaining M1 work, including import, evidence and external tools, against the package exits above.

### M2 packages

| Package | Depends on | Owned IDs | Exit demonstration |
| --- | --- | --- | --- |
| O · Additional jurisdictions | M1, local reviewer | LAW-006 | Pack-specific cases with no fallback |
| P · OCR | M1, import fixtures | DOC-008 | Uncertain amounts require confirmation |
| Q · Semantic search | M1, relevance baseline | LNK-006 | Compare retrieval quality and isolation against FTS |
| R · Executable plugins | M1, isolation review | API-007 | Resource limits, disablement and failure containment |

**M2 gate.** Introduce extensions independently after measuring the pilot. Re-run all gates before marking the entire catalogue complete.

## Iteration handover

Use the [development goal](../GOAL.md) to continue a time-limited session from the last verified result and the last recorded action.

Choose one dependency-ready package and one testable behaviour. Record owned paths and fixture contracts, then update the canonical requirement before product edits. Add evidence, implement, run the affected suites locally and the full cycle in GitHub Actions, inspect regressions and report the run ID, changed IDs, remaining blockers and next dependency. Never count this plan or a completed design as feature evidence.
