[System architecture](architecture.md) / [Design system](design-system.md) / [Roadmap](roadmap.md)

# Editor feasibility decision

**Proposed first prototype, 16 December 2026.** Start with Tiptap’s structured editor and Yjs integration, self-host the collaboration channel, and keep the contract model and export pipeline independent. This is a desk evaluation. No candidate has yet passed the Crossclause fixtures. Do not select paid components or commit to a storage format before the trial.

## Compare the same risks

| Criterion | Tiptap with Yjs | Lexical with Yjs | Server-ordered editing without a CRDT |
| --- | --- | --- | --- |
| Clause semantics | Prototype custom nodes for clauses, terms and references with a schema adapter | Prototype an equivalent node hierarchy and serialisation adapter | Reuse the same schema adapter, implement operation ordering locally |
| Concurrent work | [Collaboration extension](https://tiptap.dev/docs/editor/extensions/functionality/collaboration) binds editing to a shared document | [React collaboration guide](https://lexical.dev/docs/collaboration/react) describes distinct Yjs bindings and document layouts. Pin one compatible binding | Simpler authoritative ordering, but rebasing offline work and preserving anchors become application responsibilities |
| Pagination | Evaluate a separate renderer first. [Pages](https://tiptap.dev/docs/pages/getting-started/overview) documents dedicated pagination dependencies including table support | Budget a separate pagination adapter and measure selection synchronisation | Same renderer problem regardless of ordering |
| Undo and attribution | Use [tracked origins](https://docs.yjs.dev/api/undo-manager) for local undo and the domain log for historical reversal | Same separation, verify origin handling through the chosen binding | Record inverses and transform them against intervening edits |
| Exit strategy | Export a typed, versioned snapshot and rebuild editing state from it | Require lossless import of the same snapshot | Preserve the same snapshot schema and replay protocol |

The first candidate has a documented collaboration path and a pagination option to compare against the independent renderer. Lexical is the fallback if custom nodes, performance or dependency constraints block that path. Server ordering is a separate synchronisation choice if the shared document cannot preserve conflict semantics. Record actual licence, deployment, distribution and version constraints for each dependency before adoption.

## Document boundary

The collaboration layer owns mutable text while a draft is open. The server validates changes and materialises immutable snapshots. A snapshot contains a schema version, stable node IDs, ordered children, typed inline content, explicit references, footnotes, values, schedule versions and a presentation version. Store computed numbering as a projection. Keep review marks, presence, private notes and conversations outside the export tree.

An example fixture uses clause C4 with field paymentDays and a reference to C3. C3 defines acceptance and references a business-day definition. Moving C3 must preserve the target. Splitting it creates a lineage edge and an unresolved target where ambiguous. When both authors replace 30 with different values against the same base, compare their semantic operations before publishing the rendered amount. Convergence of underlying text alone cannot choose the intended payment term.

## Rendering trial

1. Produce an allowlisted client snapshot. Render editable Word content with an OOXML adapter, initially evaluate [docx](https://docx.js.org/). Model footnotes, internal bookmarks, numbering, fields, section breaks and repeating headers explicitly. Test imported revision marks separately from export.
2. Build paginated preview and PDF from the same print tree, page geometry and pinned local fonts. Evaluate [Playwright PDF output](https://playwright.dev/docs/api/class-page#page-pdf) in an isolated worker with no network. Wait for fonts and assets. Use the actual PDF as the final preview if browser layout diverges.
3. Compare semantic content across both files and visual pagination between PDF and preview. Word pagination may differ. Display substitutions and unsupported features before export. Verify the DOCX package, comments, tracked revisions, relationships and PDF metadata contain no private content.

## Decision record to complete after prototyping

| Fixture | Required observation | Reject if |
| --- | --- | --- |
| Two accounts, conflicting price, reconnect and undo | [Q](acceptance.md#q), operation log, final snapshot hashes from both views | Duplicate, silent overwrite or loss of another author’s work |
| Nested links, moved comments, EN and RU typing | [O](acceptance.md#o), keyboard and touch recording | Lost position, orphan with no recovery or corrupted input |
| Branded 12-page fixture, long table and footnotes | [R](acceptance.md#r), screenshots, extracted text and file inspection | Clipping, wrong reference, missing footnote or leaked metadata |
| Returned Word file with changes on and off | [M](acceptance.md#m), mapped edits against sent revision | Silent omission or wrong comparison base |
| Large agreement and simultaneous background work | [OPS-007](requirements/operations.md#ops-007), timings and memory | Lost edits or unexplained target misses |

Record dependency versions, platform, test artefacts, failure severity, remediation and decision owner. A failed trial must lead to a revised adapter or a comparison using identical fixtures before implementation proceeds.
