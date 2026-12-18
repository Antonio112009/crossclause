[System architecture](architecture.md) / [Design system](design-system.md) / [Roadmap](roadmap.md)

# Editor feasibility decision

## M0 implementation on 17 December 2026

Crossclause uses Tiptap for the structured browser editor and PostgreSQL for attributed draft revisions. The application streams saved changes to authorised colleagues and reconciles each edit against its shared base revision. It presents overlapping replacements for an explicit choice and preserves stable clause identifiers through moves and undo. The [co-editing evidence](requirements/collaboration.md#col-003) exercises independent and overlapping edits after reconnecting. The [discussion continuity trial](acceptance.md#q) follows a moved clause and its original note through reconciliation, undo and access revocation.

## Proposed first prototype on 16 December 2026

Start with Tiptap’s structured editor and Yjs integration, self-host the collaboration channel, and keep the contract model and export pipeline independent. This is a desk evaluation. No candidate has yet passed the Crossclause fixtures. Do not select paid components or commit to a storage format before the trial.

## First local trial

Open the synthetic Services Agreement in an English workspace. Edit the body of a clause and reload the same browser origin to check persistence. The outline identifies clauses by number and title. Focus or hover a reference to see an excerpt and activate it to inspect the full passage, follow a nested definition and return. Verify that opening and closing preserves the source and main reading position. At tablet width the inspector is an overlay.

This trial exercises parts of [DOC-003](requirements/drafting.md#doc-003), [LNK-007](requirements/connections.md#lnk-007), [UX-006](requirements/interface.md#ux-006) and [UX-007](requirements/interface.md#ux-007). The fixture uses fixed clause identifiers and browser storage. A failed save keeps the current edit open and offers retry. Collaboration, shared storage, authorisation, editing the clause hierarchy, pagination and exports remain separate trials. Use the fixture for local testing only.

## Continuous editing trial

The local fixture uses one editor with six fixed clause nodes. Use arrow keys to cross clause boundaries, Enter to add a paragraph and Undo across the whole draft. The outline places the caret in the selected clause and follows the current caret. Click a reference to open the inspector and mark its source. Closing it restores focus without moving the caret. Preserve the existing browser draft format when loading and saving the unified editor.

This trial covers portions of [DOC-002](requirements/drafting.md#doc-002), [DOC-003](requirements/drafting.md#doc-003), [UX-006](requirements/interface.md#ux-006) and [LNK-007](requirements/connections.md#lnk-007). Adding, removing and rearranging clauses require the later structure controls.

The regression checks in `node --test tests/prototype/*.test.mjs` cover browser draft format round-trips, clause positions and malformed clause sequences. Chrome checks cover all six outline entries, left and vertical arrow movement across a boundary, selection extension, paragraph editing and undo, reference traversal and the outline at phone width.

## Reordering trial

Use the outline controls to move a selected clause up or down. Save the new order and preserve the original clause identifiers, text, terms and reference targets. Check displayed numbers in the outline, editor links and reference inspector. Undo restores the previous order and numbering. The browser draft reader accepts the earlier format with its original order.

This trial exercises the move and renumber behaviour of [DOC-002](requirements/drafting.md#doc-002). It uses the same fixed set of clauses. The Chrome trial moved Delivery and acceptance from clause 3 to clause 2, followed the updated link from Fees and payment, undid and redid the move and reopened the saved order.

## Insertion trial

Add a titled clause after the current outline selection. Focus its empty body immediately and adjust subsequent numbers in the outline and references. Titles may repeat because links address stable identifiers. Test blank titles, undo and redo across an insertion, and reopening an older local draft. This exercises the insertion portion of [DOC-002](requirements/drafting.md#doc-002).

## Removal trial

Remove a clause from the outline. Keep at least one clause in the draft and preserve links to the removed identifier as unresolved references. The inspector explains the missing target and keeps the originating reference visible. Undo restores the original clause and resolves its references. Saving and reopening preserve the unresolved state. Chrome covered removal, inspection of the broken reference, undo and redo, persistence across reload and protection of the final clause.

## Print layout trial

Open the browser print preview from the editor. Use A4 and the current clause order, and label the result as a draft. Print the text, headings and reference labels from the document while excluding workspace controls, the outline and inspector. The browser's Save as PDF option exercises the printable document for [DOC-006](requirements/drafting.md#doc-006) and [DOC-009](requirements/drafting.md#doc-009). Chrome produced a one-page fixture and a three-page fixture at A4 size, with page counters, searchable text and the updated clause number. Visual inspection and text extraction confirmed the editor controls were excluded. Production export still requires a selectable snapshot, reproducible fonts and a verified in-app preview.

## DOCX trial

Use the editor's DOCX action to download a draft from the contract as it stood when clicked, including edits that have yet to reach local storage. Map the ordered clauses and supported inline nodes to Word paragraphs, headings and internal bookmarks. Use the same current reference labels as the editor. An unresolved target stays visible as text. Unsupported contract nodes or a failed render leave the editor intact and allow a fresh attempt.

The local adapter implements a portion of [DOC-006](requirements/drafting.md#doc-006) and [DOC-010](requirements/drafting.md#doc-010). The product still needs an authorised snapshot chooser, shared preview, footnotes, tables and a verifiable release distribution. Draft files generated in the browser use the current document state and involve no server upload. The Chrome trial downloaded edited text after a simulated save failure, retried a simulated download failure and kept the action usable at phone width. OOXML inspection checked the renumbered link, its bookmark and the absence of private fields in content and metadata. The downloaded draft rendered in LibreOffice on one A4 page with the current numbering and a page field.

## Named snapshot trial

Open Versions to capture the working contract under a name. Save each snapshot independently in browser storage, then compare it with the current draft or export its DOCX. Compare stable clause identifiers, relative order and clause content. Additions do not mark surviving clauses as moved when their relative order is unchanged. An unreadable snapshot is reported without removing other versions. This trial exercises parts of [DOC-004](requirements/drafting.md#doc-004) and [DOC-006](requirements/drafting.md#doc-006). Chrome confirmed that a saved version could be reopened at phone width, kept its original clause number in a Word download and remained accessible after an unsuccessful attempt to save another version. The download excluded the private version name. Restoration, shared author attribution and audited server storage remain open.

## Compare the same risks

| Criterion | Tiptap with Yjs | Lexical with Yjs | Server-ordered editing without a CRDT |
| --- | --- | --- | --- |
| Clause semantics | Prototype custom nodes for clauses, terms and references with a schema adapter | Prototype an equivalent node hierarchy and serialisation adapter | Reuse the same schema adapter, implement operation ordering locally |
| Concurrent work | [Collaboration extension](https://tiptap.dev/docs/editor/extensions/functionality/collaboration) binds editing to a shared document | [React collaboration guide](https://lexical.dev/docs/collaboration/react) describes distinct Yjs bindings and document layouts. Pin one compatible binding | Simpler authoritative ordering, but rebasing offline work and preserving anchors become application responsibilities |
| Pagination | Evaluate a separate renderer first. [Pages](https://tiptap.dev/docs/pages/getting-started/overview) documents dedicated pagination dependencies including table support | Budget a separate pagination adapter and measure selection synchronisation | Same renderer problem regardless of ordering |
| Undo and attribution | Use [tracked origins](https://docs.yjs.dev/api/undo-manager) for local undo and the domain log for historical reversal | Same separation, verify origin handling through the chosen binding | Record inverses and transform them against intervening edits |
| Exit strategy | Export a typed, versioned snapshot and rebuild editing state from it | Require lossless import of the same snapshot | Preserve the same snapshot schema and replay protocol |

The first candidate has a documented collaboration path and a pagination option to compare against the independent renderer. Lexical is the fallback if custom nodes, performance or dependency constraints block that path. Server ordering is a separate synchronisation choice if the shared document cannot preserve conflict semantics. Record actual licence, deployment, distribution and version constraints for each dependency before adoption.

## Concurrent replacement trial

On 17 December 2026, two isolated Node.js 26.15.0 trials started with the same synthetic clause, `Pay £30. Notice in ten days.` One pair of editors replaced `30` with `45` and `ten` with `five`. A second pair independently replaced `30` with `45` and `60` against the same starting text. Each trial applied the changes after both editors had made their local edit.

| Candidate | Independent replacements | Competing amounts |
| --- | --- | --- |
| Yjs 13.6.33 | Both changes survived and replaying the same update left the result unchanged | Both insertions appeared together as `£4560` in the observed run |
| ProseMirror collaboration 1.3.1 | Both changes survived rebasing | Applying and acknowledging the first edit before rebasing the second left `£60` |

Both clients converged in each trial. The competing-amount outcome in each trial fails [COL-003](requirements/collaboration.md#col-003). The next trial will capture replacements against their original clause and span so it can present both amounts for resolution before advancing the saved draft. Tiptap remains the editor for that trial. Presence, authorisation, reconnect and persisted history require the integrated fixture.

## Document boundary

The collaboration layer owns mutable text while a draft is open. The server validates changes and materialises immutable snapshots. A snapshot contains a schema version, stable node IDs, ordered children, typed inline content, explicit references, footnotes, values, schedule versions and a presentation version. Store computed numbering as a projection. Keep review marks, presence, private notes and conversations outside the export tree.

An example fixture uses clause C4 with field paymentDays and a reference to C3. C3 defines acceptance and references a business-day definition. Moving C3 must preserve the target. Splitting it creates a lineage edge and an unresolved target where ambiguous. When both authors replace 30 with different values against the same base, compare their semantic operations before publishing the rendered amount. Convergence of underlying text alone cannot choose the intended payment term.

## Rendering trial

1. Produce an allowlisted client snapshot. Render editable Word content with an OOXML adapter, initially evaluate [docx](https://docx.js.org/). Model footnotes, internal bookmarks, numbering, fields, section breaks and repeating headers explicitly. Test imported revision marks separately from export.
2. Build paginated preview and PDF from the same print tree, page geometry and pinned local fonts. Evaluate [Playwright PDF output](https://playwright.dev/docs/api/class-page#page-pdf) in an isolated worker with no network. Wait for fonts and assets. Use the actual PDF as the final preview if browser layout diverges.
3. Compare semantic content across both files and visual pagination between PDF and preview. Word pagination may differ. Display substitutions and unsupported features before export. Verify the DOCX package, comments, tracked revisions, relationships and PDF metadata contain no private content.

### Isolated PDF layout trial · 18 December 2026

The synthetic A4 agreement used a cover, contents, watermark, running footer and a table with 50 entries in a single long row. Playwright 1.66.0 and Chromium 160.0.8195.19 on Linux arm64 printed the current client HTML. The browser ran as an unprivileged user in a read-only container without a network or mounted application data. Chromium started with its browser sandbox when the container used the [Playwright 1.66 seccomp profile](https://github.com/microsoft/playwright/blob/v1.66.0/utils/docker/seccomp_profile.json) and the `SYS_CHROOT` capability. Neither the empty capability set nor Docker’s default profile supported that sandbox on this host.

Two runs produced the same 13 page images and named destinations. The A4 PDF had selectable text, document tags, a contents outline and embedded fonts. The table header repeated across all three pages of the long row. LibreOfficeDev 26.8.0.0.alpha0 rendered the editable Word copy as 12 pages. Both formats kept all 50 table entries, ten references and the footnote. The Linux browser selected Liberation Serif for the body. The trial does not establish a pinned production font set, browser sandbox support on other host platforms, a distributable image or a download from the application.

The local PDF Compose walkthrough on the same day built the separate Debian renderer with Chromium 161.0.8219.4 and Liberation 1:2.1.5-3. It reopened a saved snapshot after restart and downloaded a searchable PDF through the HTTPS workspace. Isolated restoration retained both the Word and PDF export events. The optional renderer remains subject to installation checks on other host architectures.

### Application export comparison · 18 December 2026

The production build of `f12d2b5` exported a synthetic named snapshot to Word and PDF while a different working revision existed. The PDF download and the saved snapshot’s paginated view had identical extracted text and page images. Both carried the numbered reference and its destination, the footnote, and the original snapshot wording. The internal note, snapshot label and working text were absent. LibreOffice opened the editable Word copy, used substitute local fonts and placed the native footnote at the foot of the page. The PDF placed its numbered explanation after the clauses. In a separate three-page table, both formats repeated the header and retained all 60 entries in order.

The verification suite validates the dated evidence against the requirement fingerprint and the source files used to produce the sample. See [DOC-006](requirements/drafting.md#doc-006). With the local renderer running, set `CROSSCLAUSE_EXPORT_COMPARISON_DIR` to collect the three snapshot copies from the report browser fixture. Set `CROSSCLAUSE_TABLE_EXPORT_FIXTURES` to collect the long-table fixture. Reopen the Word files in LibreOffice and inspect the resulting pages and PDF text against the original fixture before recording a new comparison.

## Decision record to complete after prototyping

| Fixture | Required observation | Reject if |
| --- | --- | --- |
| Two accounts, conflicting price, reconnect and undo | [Q](acceptance.md#q), operation log, final snapshot hashes from both views | Duplicate, silent overwrite or loss of another author’s work |
| Nested links, moved comments, EN and RU typing | [O](acceptance.md#o), keyboard and touch recording | Lost position, orphan with no recovery or corrupted input |
| Branded 12-page fixture, long table and footnotes | [R](acceptance.md#r), screenshots, extracted text and file inspection | Clipping, wrong reference, missing footnote or leaked metadata |
| Returned Word file with changes on and off | [M](acceptance.md#m), mapped edits against sent revision | Silent omission or wrong comparison base |
| Large agreement and simultaneous background work | [OPS-007](requirements/operations.md#ops-007), timings and memory | Lost edits or unexplained target misses |

Record dependency versions, platform, test artefacts, failure severity, remediation and decision owner. A failed trial must lead to a revised adapter or a comparison using identical fixtures before implementation proceeds.

## Local trial results

The synthetic agreement ran with Next.js 16.5.2, React 19.3.1, Tailwind 4.3.5 and Tiptap 3.35.2 on Node.js 26.15.0. Chrome automation exercised nested reference navigation and focus return, the tablet inspector, saving across reload and retry after a simulated storage failure. These checks cover the local fixture only. The linked product requirements retain their existing status.

See the [dependency review](dependency-review.md) for the licensing decisions and outstanding distribution evidence.
