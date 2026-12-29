[Home](../../README.md) / [Requirements](README.md)

# Contracts and revisions

Clauses have stable IDs and position-dependent numbers. A snapshot fixes the text, structure, parameters and schedule versions.

<a id="doc-001"></a>
### DOC-001 · M0 · verified · Start a draft

The primary journey starts inside the application without a file. Within a project, M0 offers a blank document, a versioned [template](templates.md#tpl-001) or a [duplicate](#doc-011) through the [creation chooser](interface.md#ux-008). The same chooser offers [import](#doc-007) and an [AI interview](assistant.md#ast-002) when their M1 requirements are available. Record parties, our role, transaction type, language, governing law and separately the forum or dispute process. Show missing amounts, currency, dates and agreed terms in a preparation checklist.

In contract settings, show whether the saved revision records payment amounts or basis, currency, key commercial dates or triggers, and agreed terms. Leave missing answers open. Authors can record that a field does not apply or leave it open. The entries are private drafting context and follow the brief’s revision and access rules. A recorded entry is not a finding about the contract wording.

For preparation amounts or basis, currency, dates and agreed terms, record Not applicable explicitly. Show this alongside the open and recorded states in settings and the revision’s private brief. Reopening an inapplicable field leaves it empty until the editor enters a value. Keep earlier revisions intact. Reject a saved field that has both a value and an inapplicability marker.

A blank draft starts with a title and an empty editable clause. Persist the draft and its first revision together within the selected project. An owner or a project editor can create it. Opening the existing draft and retrying a create request both preserve its identity.

From a working draft, owners and editors can record an optional drafting brief with both party names, our party’s role, transaction type, document language and dispute forum. Keep governing law and review dates as separate settings. Show the recorded role in the editor header. Save a changed brief as an attributed revision with the same wording. Identical values leave the revision unchanged. Retry an accepted change without creating another revision and flag a stale underlying revision. Restoring a saved revision restores its brief. A new copy starts with its brief fields open. Client exports use only the selected contract wording and presentation.

Editors can copy a client name from the selected project’s [client directory](workspace.md#org-009) into the other party field. List only names linked to that active project. Leave the field editable and save its value only through the usual brief confirmation. Store the copy with the revision so later directory changes leave the saved brief unchanged. A missing or unavailable list leaves manual entry available.

Editors can record payment timing in the private, revisioned brief to drive [acceptance questions](review.md#rev-010).

**Acceptance.** Save without a forum or price. Template substitutions leave the original intact. Never infer governing law from location without confirmation.

**Evidence.** [Blank creation, retry, project access and revisioned drafting brief](../../tests/requirements/DOC-001/drafting-brief.test.mjs), [creation choices and exact template versions](../../tests/requirements/UX-008/chooser.test.mjs) and [substitutions leave the source snapshot intact](../../tests/requirements/DOC-011/copy-variables.test.mjs).

<a id="doc-002"></a>
### DOC-002 · M0 · verified · Edit structure

Add, move, nest, split and merge sections and clauses. Support definitions, lists, tables and schedules. Renumber structured references automatically. Preserve lineage through splits and merges and ask users to resolve ambiguous targets. In the continuous editor, move the caret and extend a text selection between clauses using standard editing keys. Enter creates a paragraph within the current clause. Add a titled clause after the current clause from the outline, then place the caret in the new clause body. Moving a clause changes its displayed number and the numbers in references to it. Keep the same clause identifier and content in the outline and inspector.

Editors can make a clause a subclause of the preceding sibling or promote it to sit immediately after its parent. Move the clause with its descendants. Use hierarchical numbers such as 2.1 and 2.1.1 in the editor, reference controls, saved comparisons, review findings and client copies. Explicit references retain their destination anchors and display the destination number of the displayed revision. Older flat drafts remain top-level clauses. Reject an unknown parent, a cycle or an order that separates descendants from their parent.

Move complete sibling branches up and down. An inserted or split clause starts as a sibling after the original branch. Merge neighbouring siblings and keep their children under the surviving heading. When removing a heading, promote its immediate children to that heading’s level and keep their wording and anchors. Undo each operation together with its numbering and reference updates. If concurrent structural edits cannot form a valid outline, require an explicit choice in the shared draft comparison.

Rename the selected clause from the outline. The document heading, outline and inspector show the new name immediately. Preserve the stable clause identifier, content, references and existing starter question links. Undo treats the rename as one editor action. Historical revisions retain their saved headings.

Editors can toggle bulleted and numbered lists within a clause from the toolbar or use the standard typing shortcuts. Preserve clause anchors, text formatting, internal references and footnotes when creating, nesting or removing lists. Save the list structure in revisions. Show that structure in the reference inspector and print view, and use editable Word lists in DOCX. During co-editing, treat competing edits to one list as a conflict and retain both choices for review.

A footnote in a list item uses the same document-wide number and opens its saved text in the editor inspector.

Insert a table in a clause with an optional header row. Edit cells as paragraphs, including inline links, footnotes and variables. Add or remove rows and columns, and remove the table through its controls. Preserve the table and links in saved revisions, client preview and editable Word output. Treat overlapping edits to a table as a conflict. An unsupported pasted grid leaves the existing draft unchanged.

An editor can split a clause at the caret within a top-level paragraph if both portions contain content. Name the new clause before inserting it immediately after the source. Keep the original anchor, assign a new anchor to the second portion, and preserve inline formatting and subsequent blocks. List each direct reference to the original clause with its source heading and surrounding wording. Let the editor redirect individual references to the new clause at confirmation. Keep unselected references and defined-term links on the original anchor. Preserve the wording and relationship of each redirected reference and update its automatic number. Require the editor to reopen the split if the reviewed draft changes before confirmation. Cancelling leaves the draft unchanged. One undo restores the original structure and link destinations together.

An editor can merge two neighbouring clauses from Write. Keep the first heading and anchor and append the second clause's body in order. Before merging, show how many links point to the second clause. Let the editor redirect direct clause links to the combined clause or leave them unresolved for review. Defined-term links to the removed heading stay flagged for review. Keep the previous structure in saved revisions and undo the merge and any link changes together.

Record clause origins with the saved structure. A split records the original anchor and the heading shown at the time beside the new clause. A merge records the removed anchor and its heading beside the surviving clause, including earlier origins carried by either clause. Keep the recorded headings after later renaming. When concurrent wording conflicts with an origin-changing edit, preserve each proposed version with its corresponding origins for review. In the reference inspector for the current or linked clause, show these origins for the displayed revision. Open a related clause in that same revision when its anchor is present. Show the recorded heading for a removed anchor. Undo and snapshot restoration restore the corresponding origins with the wording and references. Keep origins within the original contract's revision history and exclude them from client files and new copies.

**Acceptance.** Inserting before clause 4 moves its reference to 5 with the same ID. Deletion flags the broken reference. Undo restores it. Cross a clause boundary using the keyboard, edit a paragraph and undo without changing clause identifiers. Split a clause with two separate references in one source and an internal reference in the moved text. Redirect chosen occurrences, reopen after a concurrent save and check both sets of destinations in fixed revisions. Follow a split origin, merge the new clause into another, and find the recorded origins after reopening and renaming. Check exact history, undo and a client copy. Nest and promote a branch containing more than one level. Move it beside another branch, open a reference from outside it, and compare the displayed numbers with the fixed revision, Word and the printable copy. Remove only a parent heading, verify its children remain in order, and undo.

**Evidence.** [Keyboard editing, list shortcuts and stable reference targets](../../tests/requirements/DOC-002/continuous-editing.test.mjs), [nested branches, fixed comparisons, findings and client output](../../tests/requirements/DOC-002/hierarchy.test.mjs), [split confirmation and source links](../../tests/requirements/DOC-002/split.test.mjs), [merge origins, history and clean copies](../../tests/requirements/DOC-002/merge.test.mjs), [origins during concurrent heading changes](../../tests/requirements/DOC-002/heading.test.mjs), [native lists and footnotes](../../tests/requirements/DOC-002/lists.test.mjs), [table edits, fields and export](../../tests/requirements/DOC-002/tables.test.mjs), and [fixed schedule links](../../tests/requirements/ORG-003/schedules.test.mjs).

<a id="doc-003"></a>
### DOC-003 · M0 · verified · Save without losing work

Show autosave state and last confirmed save time. Check the base revision on write. On disconnection retain unsynchronised text in the open tab, warn before leaving and allow retry and manual comparison.

While a save remains unconfirmed, repeat the same request automatically at short intervals and when the network returns. Keep editing available, show the unsaved state throughout and leave manual retry in place. Send later edits after the pending request is confirmed.

If the sign-in session ends while edits are unsaved, keep the text editable in the open tab, keep the leave warning and offer sign-in in a new tab. Save the edits once the same account signs in again. Never save them under another account. Without unsaved edits, replace the draft with a sign-in prompt.

Store each accepted save as an attributed revision and advance the document head atomically. Serialise competing saves for the same document. If an authorised editor submits a stale base, report the current head while retaining their edits. A repeated save request with the same base and content returns the original revision.

**Acceptance.** During [live co-editing](collaboration.md#col-003), merge independent changes. For incompatible edits show both versions and prevent silent overwrites. Retrying with the same key creates no duplicate. After a failed save, restoring the connection saves the original and later edits without further action. Ending the session during editing keeps the text, and signing in again as the same person saves it once. Signing in as a colleague saves nothing.

**Evidence.** [Lost acknowledgement and autosave retry in Chromium](../../tests/requirements/DOC-003/autosave.test.mjs), [automatic retry and session recovery](../../tests/requirements/DOC-003/session-recovery.test.mjs) and [co-editing recovery](../../tests/requirements/COL-003/co-edit.test.mjs).

<a id="doc-004"></a>
### DOC-004 · M0 · verified · Compare and restore snapshots

Editors name immutable snapshots. A named snapshot keeps the captured content even if the working draft changes, and editors can choose it for comparison and export. Capture a revision before review, submission for approval and export. Distinguish additions, deletions, moves, text changes and parameter changes. Restoration creates a revision.

The revision history opens within the contract's project scope. Browse older saves in descending revision order and compare a selected revision with the current saved draft. A comparison leaves the editor content and both stored revisions intact.

Give the displayed saved revision a snapshot name from the contract's version history. Restore a named snapshot as a newly attributed revision and record the original revision it came from. Check that the working head still matches the revision shown when the editor chose to restore. A concurrent change takes precedence and the editor can review it before retrying.

Choose the comparison target from the available saved revisions or the current saved head. Identify both sides by revision number. Infer a minimal set of moved clauses from their relative order. Inserting or removing a clause does not mark the remaining clauses as moved solely because their numbers shift. A moved clause can also show an edit.

When the compared revisions record different governing law, show both selections beside their revision numbers. Distinguish an open selection and a custom legal system from a built-in selection. Show a change in governing law even when the clause text matches. Use the metadata from the chosen revisions when a newer draft exists.

When a compared revision pins a different client layout, show its letterhead name and version or Plain beside the exact revision number. Report the layout change even when all wording matches.

When the selected revisions record different review dates, show the intended execution date and assessment date separately for each side. Identify an unset date explicitly. Use the exact saved values even when a later draft exists and all wording matches.

When two compared revisions differ in their drafting briefs, show the changed fields from each saved revision alongside its number. Mark an unanswered field as Open and preserve the value entered to record that a field does not apply. Show these private details only when the viewer is permitted to edit the brief. The client copy and the independent clause comparison exclude them.

In a clause with edited wording, mark removed words on the earlier side and added words on the later side, even when the editor chooses the later revision first. Show the revision number on both sides. Keep unchanged wording readable and preserve each side’s text. Bound short wording comparisons by the size of the edit so brief delays do not hide their highlights. If a change is too large for immediate highlighting, keep both passages available side by side. Keep a move without changed wording distinguishable.

If a clause heading changes, show both saved headings beside their revision numbers, even when the clause body is unchanged. Mark the earlier heading as removed and the later heading as added. A move alone leaves the heading unmarked.

In the comparison, list each added, removed or changed contract variable once, even if it occurs in several clauses. Show its saved name and value on both revision sides and identify an absent value. Compare by stable variable identity and keep the earlier and later sides consistent with the wording comparison. Do not include unchanged variables or values from a newer working draft.

**Acceptance.** Identify moves without edits separately. Restoring the first of three versions preserves the others and their attribution.

**Evidence.** [Fixed-revision comparison, short edits and attributed restoration](../../tests/requirements/DOC-004/compare.test.mjs) and [pinned client layout](../../tests/requirements/TPL-002/pinned-letterhead.test.mjs).

<a id="doc-005"></a>
### DOC-005 · M0 · verified · Approve a revision

Editors submit snapshots. A reviewer or owner comments on ranges, returns for revision or approves with reasons for exceptions. Unresolved critical findings block approval. Disclose overlapping roles.

An owner or editor can submit a named snapshot for internal review from version history. Record the selected snapshot, exact revision, submitter and time. Submit a revision once even if it has several snapshot names or the request is retried. Show the pending request on its original revision for authorised owners, editors and reviewers. Subsequent changes to the draft leave the requested revision and its status in place. Readers cannot inspect the review request. Archived projects retain existing requests for authorised viewing and prevent further submissions.

An authorised reviewer or owner can return a submitted snapshot for revision with a reason. Record the decision, author and time on the original review request. Disclose when the signed-in reviewer submitted the same revision. Competing decisions preserve the first accepted event and ask the other reviewer to reopen the history. Keep returned revisions readable with their reasons. Editing their working draft does not change the returned status, and a later saved revision can be submitted separately.

Owners and authorised reviewers can record an internal approval with a reason when the submitted revision has no structural findings under the current integrity rules, or all remaining findings are review-level risks explicitly accepted with reasons. Action-required findings block approval. Recheck the latest decisions when approving. Record the approving actor, time, rule version and exact accepted risk decisions on the request. Later changes to finding decisions preserve the approval record. Show approval beside the original named snapshot and remove it from the review queue. Approval and return are mutually exclusive decisions. If another decision wins or the project becomes read-only, ask the reviewer to reopen the history.

In a snapshot’s integrity view, show notes separately when their original clause is missing from that snapshot. Include notes recorded against that revision or an earlier one. Link each note to its original internal discussion and clause revision. Use the existing discussion permissions. Display the reason and author in the list and keep the note text in the discussion.

**Acceptance.** Editing an approved version creates a draft. Keep approval and discussion on the original snapshot. List orphaned comments separately.

**Evidence.** [Scoped review requests and decisions](../../tests/requirements/DOC-005/review-request.test.mjs), [accepted risks and action-required findings](../../tests/requirements/DOC-005/review-exceptions.test.mjs) and [approval history and notes on removed clauses](../../tests/requirements/DOC-005/removed-notes.test.mjs).

<a id="doc-006"></a>
### DOC-006 · M0 · verified · Export a contract and report

Editors select a snapshot, open [preview](#doc-009) and choose editable DOCX or print-ready PDF with reproducible fonts and numbering. Generate the client copy from the chosen document content without reading workspace panels or transient editor state. An unresolved link remains visible as draft text without a broken hyperlink. Offer a separate Markdown report with revision ID, scope, evidence, decisions and gaps. Mark drafts clearly.

Offer a Word download in the print view of a named snapshot. Build it on the server from the same saved client content as that preview. Keep the revision number in the filename and check export permission again at download.

Offer a direct PDF download from the named snapshot’s print view when the operator has configured the local renderer. Use that snapshot’s client print content and pinned layout, including local logo assets. Recheck export permission before rendering and before returning the finished file. Keep the revision number in the filename. A failed or busy renderer leaves the preview and browser printing usable and offers a retry for the same snapshot. Serve only completed files and keep them out of shared caches. The renderer receives only the client print document and has no access to the application database, user credentials or external network.

From a named snapshot’s integrity results, editors can download a UTF-8 Markdown report for that revision. Include the snapshot identifier, the rules version, governing law as recorded, checked clauses, linked evidence and coverage gaps. Indicate the availability of recorded decisions. Use the same project export permission as the client downloads, including for archived snapshots. A reviewer can read the integrity results in the workspace but needs export permission to download the report. Check that permission on every download and omit the control when it is unavailable.

**Acceptance.** Match text, numbering, links and footnotes across formats. Exclude internal notes, answers, What If conversations, saved situations, dispute scenarios, profiles and history even from metadata. Test DOCX in Word or LibreOffice and PDF against paginated preview. Preserve long table rows and searchable PDF text. Never deliver partial files after failure.

**Evidence.** [The saved snapshot, Word and Markdown downloads](../../tests/requirements/DOC-006/report.test.mjs), [a client table spanning multiple pages](../../tests/requirements/DOC-006/long-table.test.mjs), [renderer failure and revoked export access](../../tests/requirements/OPS-003/word-export.test.mjs) and [the LibreOffice and PDF comparison](../../tests/requirements/DOC-006/format-compatibility.test.mjs).

<a id="doc-007"></a>
### DOC-007 · M1 · draft · Import an existing agreement

Accept DOCX and text-layer PDF. Compare the original with parsed structure before saving. Warn about loss, tracked changes and ambiguous tables. Let editors correct boundaries and confirm. Record the import as the origin of the revision it creates, with the person who started it, in [edit history](#doc-014).

**Acceptance.** Explain image-only scans, protected files and unsupported revisions. Unrecognised pages never count as reviewed.

<a id="doc-008"></a>
### DOC-008 · M2 · draft · Recognise scanned contracts

Offer optical character recognition with page-by-page confirmation.

**Acceptance.** Require confirmation for low-confidence amounts. Flag unchecked pages in the import list.

<a id="doc-009"></a>
### DOC-009 · M0 · verified · Preview layout while drafting

Open paginated client preview from any clause without exporting. Show selected [presentation](templates.md#tpl-002), page breaks, headers, footers, numbering, tables and footnotes. Refresh after edits or mark stale. Warn when font availability or format may alter pagination in Word.

Open the print view for a named snapshot from version history. Identify the selected revision and render an isolated client document with headings, internal links and numbered explanations. Keep the saved view fixed as colleagues edit the draft. Offer the browser's print preview for this view.

Open a client preview of the last confirmed revision from the editor toolbar without creating a named snapshot. Start at the current clause when it exists in that revision. Render the saved content with the same client layout and links as the snapshot print view, using an isolated frame. Show the revision and disclose unsaved edits or a newer revision while the preview is open. Refresh on request and keep failed loads visible. Closing the preview returns to the editor without changing its selection or scroll position. Require the current export permission for each preview load. Open the browser’s print dialog from the loaded client preview so it uses that saved revision and layout.

A saved manual page break is visible as a separator in the editor and client preview. It starts the following content on a new page in the browser’s print output and becomes an editable page break in Word. The separator label is omitted from printed and exported copies.

From a loaded client preview, open the displayed saved revision in a new browser tab, anchored to the clause selected when the preview opened if that clause exists in the saved document. Close the preview dialog and return focus and position to the editor. A newer save does not advance the separate tab. Recheck export permission on opening or reloading it. Make the action available after the preview has loaded successfully.

Label the print control in both client previews so an editor can find the browser’s PDF option. Open the print dialog for the loaded saved revision. If a named snapshot’s preview fails to load, leave printing unavailable and offer a retry for the same snapshot with a fresh permission check.

Identify the letterhead name, its pinned version and the paper size in a loaded client preview. Label the plain layout and its paper size when no letterhead is pinned. Keep those details tied to the previewed revision until the editor refreshes it. Keep the labels outside the client copy.

Name the Word typeface of the previewed layout and explain that font substitution can change automatic page breaks in the exported document. Show this guidance alongside the loaded preview. Keep it outside the client copy. See [Microsoft’s guidance on missing fonts](https://support.microsoft.com/en-us/office/fonts/use-the-modern-font-picker-in-office).

Use the account’s interface language for the named snapshot view, download controls and messages about PDF availability. Keep the saved agreement’s wording and the selected client presentation.

When the local PDF renderer is configured, offer a page view on the named snapshot’s print screen. On request, prepare that snapshot’s PDF using the same permission checks, pinned presentation and preparation history as a direct download. Display the resulting pages inside the screen without starting a download. Let the editor return to the flowing preview or open the loaded PDF in a separate tab. On a render failure, keep the flowing preview usable and let the editor retry the same snapshot. Explain when the browser lacks a built-in PDF viewer and retain the standard print controls.

When the local renderer is available, the editor's client preview can show the pages of the saved revision already open in that preview. Use its saved wording and pinned layout, including the logo. Preparing pages leaves the working draft and snapshot list unchanged. Keep existing pages on the displayed revision until the editor requests a refresh. Return to the flowing preview at the clause from which it was opened. If page preparation fails, keep the flowing preview and printing available and let the editor retry. Cancel a pending page request and discard its file on refresh or close. The page view starts at page one and the flowing preview remains available for navigating to a clause.

**Acceptance.** Insert a paragraph before a table and check flow and footnote placement. Return to the editing position. Exclude internal findings and tooltips. A failed refresh never presents old layout as current.

**Evidence.** [Saved preview, repagination after inserting text before a table, numbered footnotes, private review findings, pinned branding and failure recovery](../../tests/requirements/DOC-009/print.test.mjs), [manual page breaks in client copies](../../tests/requirements/DOC-009/page-break.test.mjs) and [the saved snapshot PDF page view, retry and preparation history](../../tests/requirements/OPS-003/word-export.test.mjs).

<a id="doc-010"></a>
### DOC-010 · M0 · verified · Explain terms and abbreviations

Link selected words or abbreviations to definitions or add footnotes. Use the chosen source for [in-app reading](connections.md#lnk-007). Ask which expansion applies if ambiguous. Preserve the author’s chosen explanation in print. Update numbering and anchors when paragraphs move.

An editor can insert a cross-reference at the caret or replace a selection within one paragraph. Choose the destination by its current number and heading. Keep selected words for a definition link, or display the current destination number for a numbered reference. Store the destination's stable clause ID. Keep the chosen words and destination in the inspector and Word export, and flag a removed target.

An editor can add a client footnote after selected text or at the caret. Number footnotes in reading order and recompute the numbering when passages move. Open a footnote marker in the inspector without changing the document position. Word export uses native footnotes. Browser printing includes the numbered explanations after the contract text. Keep internal comments separate from these client-facing explanations.

**Acceptance.** Link SLA to clause 1 and footnote another word. DOCX links the first without a duplicate footnote and numbers the second with its text. Internal comments remain private. Removing the definition flags a broken link.

**Evidence.** [Labelled links and numbered footnotes in Chromium, print and Word](../../tests/requirements/DOC-010/links.test.mjs).

<a id="doc-011"></a>
### DOC-011 · M0 · verified · Duplicate a contract

In M0 create an independent draft from a snapshot within the same organisation. Offer to replace stored party, date and amount variables and select replacement schedules. Remap internal references to new IDs. Exclude approvals, discussions and reviews. Transfer between organisations follows the M1 [transfer rules](connections.md#lnk-008).

From a named snapshot, an editor can choose a title and create an independent draft in the same project. Start its history at revision 1. Copy the text, formatting and saved governing law from the selected snapshot, and issue fresh clause IDs while preserving the wording and destinations of references inside the copy. A link to a removed clause remains unresolved. Exclude snapshot labels, signing declarations and internal discussion.

When copying a named snapshot, preview its stored text variables and optionally replace their values before creating the copy. Update every linked occurrence in the new draft, leave literal wording unchanged and keep the source snapshot fixed. Reject values for fields outside the selected snapshot.

Before copying, list the separate schedules linked to the selected snapshot by contract, snapshot and revision. Explain that the source links stay with that snapshot. Quick copies omit schedule links. If the source list is unavailable, ask the editor to reopen history before copying.

From the reviewed copy form, the editor can select named schedule snapshots from the active destination project. List the contract, snapshot and exact revision for each choice. Start with no selections, and clear the selections when the destination changes. Selecting one or more creates a named snapshot of the copy’s first revision and links exactly those saved schedules in the same transaction. The schedules and source agreement keep their own wording and links. Recheck source edit access, destination edit access and every selected snapshot on submission. If a selection becomes unavailable, preserve the entered title and variable values and create no copy. Retrying an accepted request with the same selections returns the same draft and preserves any later changes to its links.

The review form can select another active project in the source organisation. Use the source project by default and for quick copies. List only projects the editor can currently edit. Choose the destination in the same form as the copy title and replacement fields. Recheck editing access to both active projects when creating the copy. If the destination becomes unavailable, create no draft. Keep the entered title and replacement values, and require the editor to refresh the destinations or select another available project before submitting again. A repeated submission of the same reviewed copy creates one draft. Keep the source snapshot, project and schedules independent of the copy, and open the new draft in its destination.

Track text variables carried forward with their original values when creating a copy. Before the editor downloads Word or opens the print and PDF controls in the workspace, show the matching variable names and values in an internal list. Use the displayed saved revision for Print Review and named snapshot exports, and the captured editor content for a draft Word download. An editor can dismiss the download review to revise the draft, or proceed once with the displayed values. A changed value or an omitted field drops from the list for that content. Returning to the carried value brings the field back. Keep the list outside the downloaded and printed content.

**Acceptance.** Editing a copy leaves the original intact. Flag omitted schedules and list unconfirmed substitutions before export. Select a replacement schedule in another editable project and open its original revision from the new copy. Reject a schedule outside the destination without creating a draft. Replace a party and date in the copy, carry an amount forward for review and preserve the original formatting and wording. Check that the copied history excludes the source's discussions, review decisions, checks and signing declaration.

**Evidence.** [Copying variables, isolating history and selecting fixed schedule revisions](../../tests/requirements/DOC-011/copy-variables.test.mjs) and [external signing stays on the original snapshot](../../tests/requirements/DOC-015/signing.test.mjs).

<a id="doc-012"></a>
### DOC-012 · M0 · verified · Switch document views

In Write, edit the rendered content directly (WYSIWYG). Reflect styles, lists, tables and variables immediately in place or in a synchronised preview on the right. Update the outline on heading changes. Offer continuous, paginated and structured clause views. [Read](operations.md#ops-006) and [Print Preview](#doc-009) show the same revision. Preserve position and selection.

An editor can switch the open draft between Write and Read without reloading. Read keeps the current text, outline and references available and suspends document editing. Returning to Write restores editing at the existing position. Switching modes does not create a revision or delay a pending save. Readers and fixed revisions open in Read.

Open the saved client preview from either text view. Check its displayed revision before comparing the text and layout with the editor. Closing it restores the originating view, document selection and scroll position.

Structure presents the document’s ordered clause headings and outgoing references. Open any listed clause in the previous text view. Editors can move a clause up or down from its row. Renumber its references using the existing clause identifiers and save the move through normal draft history. Opening or closing Structure alone preserves the caret and creates no revision. Readers and fixed revisions can navigate the list without move controls.

**Acceptance.** Heading styles update without refresh. Move a clause in structure view and open both text views. Links retain their target. Switching views creates no edit.

**Evidence.** [Editing, pending saves and selection across Write, Read and preview](../../tests/requirements/DOC-012/text-views.test.mjs), [structure and revision-specific references](../../tests/requirements/DOC-012/structure.test.mjs) and [paginated client preview](../../tests/requirements/DOC-009/print.test.mjs).

<a id="doc-013"></a>
### DOC-013 · M0 · verified · Flag text for colleagues

Editors and reviewers select a range or clause and add an internal note or flag it as unresolved, investigate, check with client, discuss with partner or seek legal review. Show yellow highlighting with a text label, discussion, assignee and status in the project question list. Authorised colleagues can jump to the text, close and reopen items.

A collaborator can open a note form from a saved selection of text in one paragraph. Preview the selected words and record their positions and quote with the exact revision and clause. Verify the quote against the stored revision. Leave the thread attached to the original passage if a later revision changes its wording. From the thread, open the exact saved revision with its quoted words highlighted. Show the flag’s reason in the editor bar, associate it with the highlighted words and link back to its discussion. If the viewer can read the revision but cannot read the note, open the revision without the annotation. Keep the annotation, its label and its discussion link out of client copies.

Open the internal notes for a working draft from the current clause. An owner, editor or reviewer can flag a saved clause with a reason and a note. Record the author and original revision with the stable clause ID. Keep the note attached when a clause moves. When its clause is missing, show the note under Removed clauses and retain the original revision link. Limit the notes and their metadata to authorised owners, editors and reviewers.

List open clause flags in the organisation’s question directory under the relevant contract. Show their reason, author, current assignee, short excerpt and discussion link. Keep a flag available when its clause is removed. Resolving a flag or archiving its project removes it from the open list. Reopening an eligible flag makes it visible again. Ordinary notes do not count as flags.

**Acceptance.** Test shared notes, moved clauses and orphaned flags after deletion. Exclude highlighting, names and notes from client exports.

**Evidence.** [Labelled saved selections and clean client copies](../../tests/requirements/DOC-013/selected-wording.test.mjs), [open and assigned flags through moves and removal](../../tests/requirements/DOC-013/open-flags.test.mjs) and [shared discussion continuity](../../tests/requirements/COL-004/discussion-continuity.test.mjs).

<a id="doc-014"></a>
### DOC-014 · M0 · verified · Trace authorship and label versions

Group consecutive edits by author, clause and session into meaningful changes. Show the author, UTC save time, editor as the origin and diff of each change. [Imports](#doc-007) and [agents](integrations.md#api-009) later add their own origin and the person who initiated them. Separate authors and manual checkpoints. Allow manual versions, audited label changes and insertion of a chosen version label via a [template field](templates.md#tpl-004).

Show the recorded author's display name and save time beside each revision in the contract's version history. Capture the name when a new revision is committed, including restoration and reversal. For older revisions populate the name from their stored author account during migration. Keep the original account identifier and display name when project access changes. Exclude revision attribution from client copies.

From an attributed revision after the first save, open its changes from the immediately preceding revision. Compare those two fixed saves even when a newer working draft exists. Keep both revisions and their attribution intact.

Offer an edit history alongside the individual revision list. Group consecutive editor autosaves that change the same single clause in the same open editing session under the same author. A different author, editing session or clause starts a new group. A save that adds, removes, moves or changes several clauses appears as its own entry. Treat a named snapshot as a boundary after its saved revision, including when a colleague names that revision later. Older revisions without editor session information remain available in the individual list.

For each entry show the author, editor origin, UTC save interval, and clause heading or document scope. Open a comparison from the revision immediately before the first save to the last saved revision in the entry. Keep both ends fixed after subsequent saves. An exact retry retains the same revision and attribution. Keep the editor session identifier out of the interface and client copies. Read entries and comparisons with the same current access as individual revisions.

Show each saved snapshot restoration and selective reversal as its own entry in edit history, including records that predate editor session tracking. Identify the acting author and UTC save time, and link to the exact restored or reversed revision. Compare the save immediately before the action with the save it created. Future edits and exact retries leave that entry and both comparison endpoints unchanged.

Show an accepted [batch of wording proposals](#doc-018) as one separate entry in edit history, whether it changes one clause or several. Identify the person who accepted it and the UTC save time. Compare the saved revision immediately before acceptance with the revision it created. Keep the entry stable after a retry or a later edit. Project readers can see the attributed revision and comparison while proposal text, reasons and numbers retain the existing internal access rules. Leave the entry out of client copies. A decision that does not create a wording revision adds no edit-history entry.

Show wording added from the company’s [bank details](workspace.md#org-007) as its own entry that names the receiving clause, the acting author and the UTC save time. Project readers can see it because the wording is part of the contract. Leave the bank details version out of the entry.

Show a separate edit-history entry when a save changes governing law, the client layout, review dates, the drafting brief or the selected company profile. Identify what changed, the acting author and the UTC save time. Link to the fixed comparison with the previous revision. Show the drafting-brief entry only while the viewer can edit the project, and the company-profile entry only to organisation owners with project read access. Other settings entries follow current project read access. Apply these restrictions to list entries and pagination. An unchanged value and an exact retry add no entry.

An editor can change a named snapshot’s display label from version history. Keep each label change with its previous label, recorded author and UTC time. Require the previous label version to match when saving. An exact retry returns the original change and a competing editor reopens the latest label to try again. The snapshot keeps its original name, revision, share link and exported wording. Show the original name and the label history beside the current display label. Colleagues with project read access can view the label history.

**Acceptance.** Two people edit one clause, then one of them accepts a proposal for it. Show three attributable changes without logging keystrokes. Moving a label cannot replace a previously exported snapshot. Restoration creates a new version. From edit history, follow a restoration and a selective reversal to their referenced revisions and compare the resulting saves. Change contract settings and open their exact comparisons after another save. Add bank details to a clause and find that save in edit history. Check the different entries visible to the owner, an editor, a reader and a colleague whose project grant was revoked. Accept proposals that change two clauses and hold another. Find exactly one attributed edit and compare the two fixed revisions after a later save. A reader can see the new wording in that comparison without gaining access to the private proposal notes.

**Evidence.** [Attribution, fixed comparisons and snapshot labels](../../tests/requirements/DOC-014/authors.test.mjs), [autosave groups, session changes, settings changes, bank details and access boundaries](../../tests/requirements/DOC-014/edit-groups.test.mjs) and [attributed proposal acceptance and fixed comparisons](../../tests/requirements/DOC-014/proposal-history.test.mjs).

<a id="doc-015"></a>
### DOC-015 · M0 · verified · Record external signing

An editor can mark a snapshot as signed with a date and explanation without uploading the signed original. Attribute the user declaration and audit corrections. Distinguish internal approval from external signing.

Record the external signing declaration against a named snapshot. Show its date and explanation in version history. A correction adds a new declaration with its own author and recording time, and retains the previous declaration. If another colleague has corrected it, reopen version history before applying a further correction.

**Acceptance.** Mark V2 while V3 exists. V3 stays a draft. The marker neither authenticates the signature nor copies the original. Duplication drops the marker.

**Evidence.** [External signing and draft duplication in Chromium](../../tests/requirements/DOC-015/signing.test.mjs).

<a id="doc-016"></a>
### DOC-016 · M1 · draft · Consolidate amendments as at a date

Link multiple amendments to the original snapshot. Record execution and effective dates, status, precedence and confirmed replacements, insertions and repeals. Show the original, individual amendments, comparison and a consolidated view with sources for every change. Model drafts separately. Label consolidated text for reference only.

**Acceptance.** With three differently dated amendments, check original, intermediate and current views. Surface unknown dates and conflicting precedence without silently choosing. Renumbering retains lineage.

<a id="doc-017"></a>
### DOC-017 · M0 · verified · Undo an individual change safely

Track every accepted content, formatting and structural change within [attributed history](#doc-014). Group typing into meaningful edits. Local undo and redo target the current author’s actions. Authorised editors can separately select a historical change, preview its inverse against the current draft and confirm a new, attributed revision linked to the original. Preserve intervening contributions. Where later edits depend on the target, show the conflict and require manual reconciliation.

From version history, an editor can preview undoing a saved revision against the current saved draft. Show the proposed changes when the inverse preserves later edits. If changes overlap, show the earlier, changed and current wording alongside the conflict. Report structural conflicts and any references that would lose their targets before an editor can apply an inverse. Opening a preview leaves all revisions intact.

In a conflict-free undo preview, compare the structural checks for the current and proposed drafts. Show new, cleared and changed findings, including omitted starter sections and changed sets of unresolved references. Identify the clauses or starter headings involved. Keep recorded decisions with their saved revision. If a later revision changed a shared variable again, show its earlier, changed and current values in the conflict preview.

An editor can apply a conflict-free preview as a new revision. Bind the action to the saved head used in that preview. Check project access, recompute the inverse on the server and require a new preview if the head has advanced. Attribute the revision to its editor and link to the revision it reverses. A repeated submission of the same confirmed preview returns the original result.

**Acceptance.** A changes a deadline and B edits a separate sentence. Undoing A’s deadline preserves B’s work and both original entries. If B subsequently changed that same deadline, show the conflicting versions before any reversal. Recheck affected references and findings. An approved snapshot remains immutable.

**Evidence.** [Attribution, conflicts within a paragraph, variable values and approval preservation](../../tests/requirements/DOC-017/undo-preview.test.mjs), and [ordinary undo and redo in the editor](../../tests/requirements/UX-004/commands.test.mjs).

<a id="doc-018"></a>

### DOC-018 · M0 · verified · Propose clause changes for decision

An editor can record a change proposal against a clause instead of editing the text. This works without a model or assistant. A proposal holds a short whole number that is unique within the contract, the clause and base revision, the current and proposed wording as a diff, the reason, an optional risk scenario, the expected effect and its sources. Record each source as a reference with a short note, and label a statement without a source as judgement. Beside the proposals, list the related clauses found by [impact analysis](connections.md#lnk-002) and the other contracts that [refer to the clause](connections.md#lnk-011). Statuses are proposed, accepted, held, rejected, withdrawn and superseded. Show each open proposal beside its clause, with the proposed wording highlighted in context on the sheet before any decision.

An owner or project editor can propose a replacement for words selected within a saved paragraph. Verify the original wording against the exact saved revision, show the selected words with their surrounding text and save the proposed wording, reason, expected effect and optional scenario and source notes. Assign the next proposal number within the contract and keep it when the request is retried. Show the difference in context and the related clauses from the saved revision. List current references to the clause from other contracts that the colleague can open. Keep a proposal attached to the same clause after a move. Owners, editors and reviewers with access to the project can read the proposal history, including in an archived project. Require edit access to an active project to record a proposal.

In the current draft inspector, list open and held proposals for the current clause with their stable numbers, and let colleagues open older proposals and the full history. Choose a proposal to highlight its original words and show the replacement beside them on the sheet. Keep the draft and client copy unchanged. Show the overlay only for a saved passage whose wording and structure still match its source. Follow a move by clause identity, and take colleagues to the original proposal when its passage has changed. Close the overlay on a clause or view change, when the draft is edited or when the colleague dismisses it. Apply the same project access as the internal proposal history.

Editors decide proposals one at a time or as a batch and can accept only some of them. Before applying, repeat the chosen numbers with their clauses for confirmation. Apply accepted proposals as one attributed revision per decision and leave held proposals open. If the clause changed after the base revision, show the conflict and require a refreshed proposal: a new one against the current wording, which can supersede the old one. A rejection needs a reason. A proposal never changes the text by itself. Build the preview from the current saved revision and the exact selections recorded in the chosen proposals. Identify missing or changed clauses and overlapping selections by proposal number before confirmation. Run the same validation before applying the batch. Allow neighbouring selections and moves that keep the clause wording and structure intact.

Confirm the reviewed selection against the same saved revision. Store accepted wording as one attributable revision, keep held proposals available for further decisions and record rejected proposals with a reason. Keep the date, person and originating proposal in the clause rationale for each acceptance or rejection. Expose a link to the original proposal in comparisons and the private rationale report. A retry of the same confirmed batch returns its original result.

A project editor can withdraw an open proposal or mark it superseded by a later open proposal for the same clause. Require a reason. Keep the original proposal, the actor and UTC time, and, for a replacement, a direct link to its successor. Withdrawn and superseded proposals leave the open list and cannot be accepted, held or rejected. These actions leave the saved wording and its revision unchanged. An exact retry returns the saved outcome.

**Acceptance.** Present four proposals for one section, accept the first, second and fourth and hold the third. Confirm the list, then find one new revision with three changes and the third proposal still open beside its clause. A proposal for a clause edited in the meantime cannot be applied until it is refreshed. A rejected proposal stays in the [clause rationale](#doc-019) with its reason. In a clause that has not changed, preview a held proposal on the sheet. Supersede it with a later open proposal for the same clause, then withdraw that replacement. Both proposals stay in history with their reasons and leave the saved revision as it was.

**Evidence.** [Record wording proposals against saved passages](../../tests/requirements/DOC-018/record-proposal.test.mjs), [preview on the sheet and confirm selected proposals](../../tests/requirements/DOC-018/proposal-preview.test.mjs), [withdraw or supersede an open proposal](../../tests/requirements/DOC-018/proposal-dispositions.test.mjs) and [refresh, decide and read proposals as a team](../../tests/requirements/DOC-018/proposal-team.test.mjs).

<a id="doc-019"></a>

### DOC-019 · M0 · verified · Keep a rationale history for each clause

Each clause has a rationale history beside its text. An entry records a saved change to the clause ([DOC-014](#doc-014)) or a decision to keep its wording, with the reason, sources, originating proposal or decision, author and UTC time. Editors write entries by hand, and no model or assistant is needed. An accepted [proposal](#doc-018) creates an entry. Editors can add an entry, correct it or mark it superseded, and a correction keeps the earlier wording. An entry can record a recommendation the team declined and why. Mark the latest saved change to the clause while it has no recorded reason.

From the current clause in the inspector, open the rationale alongside its exact saved wording. An organisation owner or project editor can explain a change, record a decision to keep the wording, or record a declined recommendation. Bind the entry to the displayed revision and clause identifier and require a reason. If later saves changed only other clauses, bind the reason for a change to the save that changed this clause. Accept optional source references with notes, display them as supplied and label a reason without references as judgement. A correction or supersession appends an attributed entry for the same clause and revision. Keep the prior entry available and ask the editor to reopen if another editor already replaced it. An exact retry returns the saved entry. Owners, editors and reviewers with access to the project can read the history, including in an archived project. Require edit access to an active project for writes.

Show the three newest entries in the Clause panel below the clause's links, newest first, with a link to the full history. Keep the mark for a missing reason there and beside the saved wording, and name the revision that changed the clause even after later saves. Do not mark the contract's starting text or offer it as a change to explain. Mark an earlier unexplained change when its own revision or a comparison that ends with it is opened. If the panel cannot load the history, say so and remove the entries. In a saved version comparison, show current rationale entries beside the clause's latest content change between the selected revisions. Identify the save that the entries explain, even if a later save renumbered the clause. Show a short preview with sources and a link to the fixed clause history. Mark a change with no current reason, including a removal. A move without a content change has no rationale preview. Keep the two revision bounds when a newer draft exists and apply the same project access as the internal history. Follow the clause through moves and renumbering by its stable identity. The history is internal. Exclude it from client copies, ordinary exports and every view open to project readers, including shared links. From a named snapshot, an editor can download a separate internal Markdown report under the same export permission as the [Markdown integrity report](#doc-006). List each clause in that snapshot with its saved wording and the current rationale entries attached to that or earlier revisions. Show their source revisions, sources, authors and UTC times. Exclude superseded entries and decisions attached to later revisions. Identify clauses with no rationale. Record the download against the exact named snapshot and revision.

**Acceptance.** Change a payment term from 14 to 30 days with the reason that the client prefers it. Opening the clause’s rationale shows that dated entry with its reason and source. Reverse a claim period after a later legal review and see both entries with their dates. A client PDF contains no rationale. An unexplained edit appears as missing a reason.

**Evidence.** [Manual rationale, fixed wording, corrections and project access](../../tests/requirements/DOC-019/manual-rationale.test.mjs), [clause rationale in fixed version comparisons](../../tests/requirements/DOC-019/comparison-rationale.test.mjs), [editor entries, the lasting mark and the Clause panel](../../tests/requirements/DOC-019/clause-panel.test.mjs), [accepted proposals, long histories and client documents](../../tests/requirements/DOC-019/rationale-history.test.mjs) and [private Markdown rationale exports and audit](../../tests/requirements/DOC-019/rationale-report.test.mjs).

<a id="doc-020"></a>

### DOC-020 · M1 · draft · Follow versions across a contract set

A project view lists every contract, schedule and contract created from a template with its version label, status, last change, open [proposals](#doc-018) and [open questions](review.md#rev-020). Statuses are draft, released, sent, signed and superseded. Offer a version scheme an owner can adopt: drafts use 0.x and increase once for each accepted batch; presentation-only changes keep the label; release as 1.0 requires explicit confirmation and passing [structural checks](review.md#rev-002); later releases use a minor or major increase chosen by the editor. Show documents changed by one decision together. The signed status comes from the [external signing declaration](#doc-015), and a signed version stays frozen.

Keep deviations for one client in that client's contract rather than in its template. When a template changes, offer the change to unsigned contracts created from it for review and never apply it silently.

**Acceptance.** Accept a batch that changes a master agreement and a statement of work template. Both labels increase and the project view shows them as one decision. A layout-only change keeps the label. Release is refused while a structural check fails. A signed contract cannot be edited, and a template change reaches only unsigned contracts after review.
