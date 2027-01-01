[Home](../../README.md) / [Requirements](README.md)

# Clause links and reuse

[Access controls](workspace.md#org-004) apply throughout traversal. Record each link’s type, direction, origin, source and target ranges and confirmation state.

<a id="lnk-001"></a>
### LNK-001 · M0 · verified · Trace dependencies

Show incoming and outgoing references, definitions, exceptions, precedence and obligation dependencies in the side panel. If a target is removed, show the unresolved reference in the text and inspector until the author resolves it or restores the target. Editors add and reject links. Distinguish explicit numbers and defined terms from inferred links.

When inserting a clause link, an editor can identify it as a cross-reference, definition, exception, rule of precedence or obligation dependency. Store that choice with the explicit link. Show the recorded link type with outgoing links and direct incoming references in the inspector. Multiple link types between the same two clauses remain distinguishable. Copying or renumbering a draft preserves the type. Client copies use the author’s link text or current clause number.

From an inline reference’s inspector, an editor can change its destination, relationship and displayed wording, or remove the link while retaining custom wording. An unresolved link always allows reselection of its destination. If headings repeat, show numbered destinations and ask the editor to choose by clause number. Apply the edit to the source reference as one undoable change. Reopen the link if the document has changed since the editor opened the form.

In the selected clause, recognise an English plain-text mention of a single clause or subclause by its complete number, such as `clause 2` or `clause 2.1.3`. Resolve the full number against the displayed revision and never substitute an ancestor for a missing descendant. Omit ranges, shorthand number lists, lettered suffixes and mentions expressly scoped to a different document or schedule. List each possible destination once, separately from explicit links. Open a candidate in the inspector on request. Returning to the source keeps the wording, selection and dependency graph unchanged.

**Acceptance.** Navigate from payment to the business day definition and back without losing the cursor. Ask about ambiguous titles. Terminate cycles safely. Inspect a typed subclause number before and after a structural move. The fixed revision resolves its original number, and the live revision resolves only the full number currently present. A range or an absent subclause creates no candidate for a parent or endpoint.

**Evidence.** [Typed links, cycles and plain mentions across live and fixed outlines](../../tests/requirements/LNK-001/link-types.test.mjs) and [nested inspection with cursor restoration](../../tests/requirements/LNK-007/inspector.test.mjs).

<a id="lnk-002"></a>
### LNK-002 · M0 · verified · Assess the impact of an edit

List directly and indirectly affected passages, including schedules, with dependency paths. Mark related findings stale. Leave unstructured text unchanged.

The reference inspector shows which clauses depend on the selected clause through explicit internal links, including links to defined terms. List direct links before indirect dependencies and show a shortest path for each indirect result. Visit each clause once even when the document contains cyclic links. Open a dependent clause in the inspector and retain the original drafting position.

Before removing a clause with dependent passages, show direct sources that will retain unresolved links and indirect dependencies with their paths. Cancelling leaves the document and its selection intact. If the working document changes while the warning is open, ask the editor to reopen it against the current wording. Confirmed removal preserves the referenced links for review and supports undo.

From a named schedule snapshot, show the agreements that currently link to that exact snapshot. Open each agreement’s fixed revision and keep the association visible when either working draft changes. In both directions of the schedule register, label a newer working revision alongside the linked revision. The link still opens the revision selected when the association was made. List indirectly linked schedules and agreements separately. Show a shortest route through the visible named snapshots, including each revision, and open the exact endpoint. Cyclic links terminate and a snapshot appears at most once in each direction. Use the same project access as the schedule register. Keep authorised paths in read-only archives and stop following a link when it is removed.

When a newer revision is saved after an in-editor integrity check, mark each displayed clause finding that depends on an edited clause as needing recheck. Include findings on edited or removed clauses and findings reachable from an edited, added or removed clause through explicit references in the checked or newly saved revision. Keep showing the original result, its fixed link and the existing option to run the check again. Leave unrelated findings unflagged. Rechecking the latest revision clears these markers. Keep saved reports and triage decisions with their original evidence.

**Acceptance.** Changing a time definition highlights dependent payment and penalty terms. An unrelated finding remains unflagged. Open a marked finding on the checked revision, then recheck the current revision. Preserve closed findings with their original text.

**Evidence.** [Direct and indirect clause links and related findings](../../tests/requirements/LNK-002/impact.test.mjs) and [version-pinned routes and cycles through the schedule register](../../tests/requirements/LNK-002/schedules.test.mjs).

<a id="lnk-003"></a>
### LNK-003 · M0 · verified · Find comparable clauses

Search project words and exact phrases by default. Explicitly extend to authorised projects or [multiple organisations](#lnk-008). Find clauses by catalogue purpose regardless of heading. Filter by topic, date, approval status, party role and law. Show context, source, revision and approval.

In organisation and project search, a governing-law filter limits results to contracts and clauses whose latest accessible revisions match the selected law. Offer the supported preset names, an exact named law and an option for drafts with no law selected. Search named laws without case sensitivity. Retain the query and selected filters after showing results so authors can run the same search again. Keep search and saved comparisons independent of the interface language.

Owners, editors and reviewers can filter contracts and clauses by the internal approval status of the latest accessible saved revision. Distinguish approved, awaiting review, returned and unsubmitted revisions. Display the selected status and link matches to the exact saved revision. When a new draft revision exists, an earlier approval remains in its history and does not qualify the new revision. Apply the same [review permissions](drafting.md#doc-005) to eligibility and result metadata.

An owner or editor can filter contract and clause matches by Our party’s role in the current saved drafting brief. Match the complete role without case sensitivity. Return only contracts whose brief the viewer can edit. Show the recorded role and link to that exact saved revision. Keep the role independent of governing law and review status. When filters yield no matches, suggest broadening the active filters.

In workspace search, filter contract and clause matches by an exact [contract tag](workspace.md#org-011). Match the complete label without case sensitivity or leading and trailing spaces. Treat the tag as a filter on the accessible contract and retain the original keyword or phrase query. Apply the project, archive, law and other selected filters together. A removed tag stops qualifying that contract on the next search.

Let a reader choose a bundled starter as a workspace search filter. Restrict results to accessible contracts and clauses with that recorded starter, including clauses that have been renamed. Apply the keyword query and other selected filters to the same scope. Identify the recorded starter version and link each match to its exact saved revision. Keep the chosen starter in the search form.

Filter keyword or phrase matches by the recorded purpose of a bundled starter clause. Offer payment and invoicing, acceptance and testing, and termination and exit. Match the original section of the exact bundled starter version even if an author renamed its heading. Show the original catalogue heading beside the current wording and open the exact saved revision. Apply the other selected search filters. Leave clauses without a recognised source section out of a purpose-filtered search.

Select two saved clause matches from workspace search and open them side by side in a separate tab. Announce that the comparison opens a new tab. Keep the original search term, project, date filters, selection and results in the open search page so the editor can return to them. Keep the saved revisions fixed when the live drafts change. Show the project, contract, governing law and exact source link for each clause. Preserve the wording, paragraphs, lists, cross-references and footnotes. Check both sources in the current organisation and active projects on every comparison load. If either source is unavailable, withhold the comparison.

Highlight wording that differs between the two saved clauses, including amounts and triggering events. Keep each passage in its existing order and preserve formatting, tables, lists, link labels and footnotes. Apply the same [wording comparison limits](drafting.md#doc-004) to clause search results. If the passages exceed the bounded comparison, keep both complete passages available for manual comparison. Show the internal review status of each exact revision to owners, editors and reviewers with access to that review history. Readers see the permitted clause wording without internal review metadata. A newer draft or a review decision on another revision leaves the comparison’s source status and wording unchanged.

**Acceptance.** Find tagged Fees and Invoicing clauses by payment deadline. Start in the project scope and extend to other authorised projects. Compare days and triggering events side by side, then return to the same search term, date filters and selection. Suggest adjusting filters on empty results.

**Evidence.** [Scoped clause searches, combined filters and separate-tab comparisons](../../tests/requirements/LNK-003/compare.test.mjs), [wording highlights across formatting and structures](../../tests/requirements/LNK-003/wording-diff.test.mjs) and [explicit search across owned organisations](../../tests/requirements/LNK-008/owned-search.test.mjs).

<a id="lnk-004"></a>
### LNK-004 · M1 · draft · Curate reusable wording

Owners publish reviewed, anonymised copies to selected projects with topic, purpose, permitted alternatives and review date. Owners select recommended examples. Show exceptional concessions and rejected proposals only through explicit filters with reasons. Insertion creates an independent copy with provenance and terminology checks.

Include preferred terms and expressions alongside complete clauses. Search by wording or intended effect. Distinguish company-approved wording, examples from earlier agreements and external drafting guidance. For external examples show the jurisdiction, context, [source](evidence.md#law-005) and review date. Frequency or formal style alone never establishes a legal requirement or company preference.

**Acceptance for terminology.** Find a preferred expression and a different example used in a previous negotiation. Show their respective origins in [language review](review.md#rev-008). With no supporting source, do not label either expression as standard UK practice.

**Acceptance.** Users without source access see only published material without private metadata. Of standard, exceptional and rejected terms, recommend only the standard one by default. Withdrawal removes search results but preserves inserted text.

<a id="lnk-005"></a>
### LNK-005 · M1 · draft · Explore the link map

Explore links by type and depth. In a private review, distinguish suggested connections from established links and [confirm or reject each suggestion](#lnk-011) after comparing both passages. A rejected hypothesis cannot act as a confirmed exception.

From the [Project view](#lnk-012) or [project chat](assistant.md#ast-005), ask what the project covers. Show the latest permitted project summary, when it was prepared and whether it still reflects the saved contracts. Explain each agreement’s purpose, how the obligations fit together and which questions remain open. Link claims to their saved passages and offer the [agreement summary](review.md#rev-007) for each contract. Include independent agreements. A link to another project does not include that project in the summary.

**Summary history.** Offer Generate or Refresh explicitly under the [processing policy](operations.md#ops-008) and [budget](models.md#mdl-003). Reading a summary or opening the map costs nothing. Show the proposed sources and any gaps before confirmation. Save each successful run as a new version with requester, time, model, covered contract revisions and links. Keep earlier versions available separately from draft history. Mark a summary out of date when the contract set, wording or dependencies change. Withhold a superseded response and keep the previous version after a failed refresh. Check access to all contributing material before showing any version, including through chat or browser history. Withhold an inaccessible version and its metadata.

**Acceptance.** Summarise two linked agreements and an independent one. Edit one agreement and reopen the map. The last version shows its original sources and a refresh prompt without running a model. Refresh once and inspect both versions. Revoke source access and verify that neither the map nor chat discloses derived text.

<a id="lnk-006"></a>
### LNK-006 · M2 · draft · Search by meaning

Combine full-text and vector retrieval. Explain matches and display index version. Apply data transfer controls to embeddings.

**Acceptance.** Compare the first five results with hand-labelled paraphrased queries. Text search remains available without the model.

<a id="lnk-007"></a>
### LNK-007 · M0 · verified · Inspect references without losing position

In editing and reading views, hover or focus for an excerpt or a defined term’s expansion. Click, tap or press Enter for full text on the right, or an overlay on narrow screens. Open nested links in the same panel. Back restores the previous passage and panel scroll position. Keep the initiating reference visually marked while its inspector is open. Keep the excerpt inside the viewport. Closing returns focus to the source and preserves the document selection. Print ordinary references with current numbering.

The inspector keeps the clause’s paragraphs, line breaks and inline formatting. Long passages scroll inside the inspector. Follow a nested reference directly from the passage. Selecting a different reference in the document starts a new inspection from that location.

**Acceptance.** From clause 3 open 20, then a definition in 1. Return to 20 and close. Preserve main scroll and cursor. Print no panel controls. Never show cached excerpts for inaccessible targets.

**Evidence.** [Nested inspection, focus, touch and access revocation in Chromium](../../tests/requirements/LNK-007/inspector.test.mjs).

<a id="lnk-008"></a>
### LNK-008 · M1 · draft · Search and transfer across organisations

Explicitly select multiple [permitted organisations](workspace.md#org-006) from local search. Label results by organisation. Preview clause, template and document copies and check write access. Keep personal template versions and links to authorised organisation material in a personal library. Check provenance each time. Require separate approval to publish an independent copy.

From an organisation's search page, an owner can explicitly select multiple organisations they own and search active projects, agreement titles and saved clause text. Offer the action only when the starting organisation allows sharing. Show the organisation and exact saved revision for each result. Require current ownership, the signed-in session policy and sharing at both ends. Recheck each setting after the searches complete. Omit an organisation whose settings or access changed and remove the entire combined result if the starting organisation became isolated. Do not retain a shared result or query between visits.

**Acceptance.** Isolation blocks linked material even through old library links. Before transfer show remaining details and dependencies, exclude internal discussions and allow field replacement and link repair. Colleagues have no personal library access by default.

<a id="lnk-009"></a>
### LNK-009 · M0 · verified · Search the workspace

Cover projects, folders, clients, agreements, clauses, linked definitions, project templates, internal notes, discussion replies, clause questions, drafting decisions and clause rationale. Default to the current organisation. Extend through [LNK-008](#lnk-008). Include named versions on request. Group matches by type and show where each one comes from. Filter by project, project client and date, and narrow contracts and clauses with the [contract filters](#lnk-003). Open the exact match. Wording proposals and finding decisions stay in their own lists.

Search project and contract names, current saved clause text and internal notes from the organisation workspace. Accept words or an exact phrase in quotation marks. Offer an optional project filter from the user's visible projects. Group the results by type, identify their sources and link to the matched clause revision or note. Apply the same project and note permissions to matching text, snippets and result counts.

Search ordered and unordered lists inside saved clauses, including nested items and their footnotes. Preserve reading order for quoted phrases, with the same project access and revision links as other clause text.

On request, workspace search groups linked definitions separately from other clauses. Match the heading and wording of a clause targeted by an explicit Definition relationship in the same saved contract revision. Show each matching definition once with its excerpt, source and saved revision, and open the exact clause. Apply the same current project, law, approval, role, archive and date filters as for clause results. Use the current saved revision for new searches, so removing the final definition link removes the definition result while its wording remains searchable as a clause. Require full access to the saved contract before returning the definition or its count. The clause-purpose filter continues to return clauses only.

Group clause flags separately as clause questions. Match the note text or the saved highlighted wording, and show the matched excerpt, recorded flag reason and current open or resolved state. Link to the exact discussion and show its original clause revision. Use the original posting date and the existing project and archive filters. Apply current discussion access to search text, snippets, counts and direct links. Removing or changing the clause leaves the original question searchable for authorised colleagues.

Search the body of replies in accessible clause discussions separately from the original notes. Link a result to the exact reply in its original thread, using the reply’s posting date for date filters. Apply current project and discussion access to the result, snippet and count.

In the current organisation’s search, match the answer or reason on the latest recorded decision for each drafting question. Group these results as drafting decisions. Show the project, contract, matched excerpt and recorded revision and link to that exact event in the private decision history. Use the event’s UTC recording date and the same project and archive filters as other internal records. Apply current history access to results, counts and direct links. Keep superseded decisions in the private history and leave the scope of combined organisation searches unchanged.

Search the recorded reason in [clause rationale](drafting.md#doc-019) in the current organisation. Match active entries and group them separately, with the recorded clause heading, exact revision and a short excerpt. Open the exact entry beside the wording of that revision, with a link to the full rationale history. A replacement or supersession removes the older reason from new searches and leaves it available through its authorised history link. Apply the same current permissions as the history to the match, count and direct link, using the recording date for UTC date filters and the existing project and archive scope. Keep rationale out of combined organisation searches.

Include accessible project folder names with a link to the matching folder. Include accessible client names. A project filter includes clients linked to that project. Return each matching client record once and link to its visible directory or project entry.

Offer a Project client filter in the current organisation. List clients linked to at least one visible project in the current archive scope. With a client selected, search only visible projects currently linked to that client and apply other filters as usual, including when named versions are included. The Clients group may return only the selected record, when its name matches and it has a link in the filtered project scope. A missing or inaccessible client contributes no matches or counts. Turning off archived projects clears a selected client whose only visible links are archived.

Search the names and descriptions of [project templates](templates.md#tpl-001) in available projects. Group matches separately and identify the project and template version. Open the exact version in its library. Use the same current editor access as the library. Record the UTC publication time when a project template version is created, and use that time for date filters. Keep versions with an unknown publication date available in unfiltered searches and omit them when a date filter is selected. Withdrawing or restoring a version preserves its original publication time. Contract-specific filters apply to contracts and clauses.

Maintain a PostgreSQL full-text index of the current saved clause content. Add and advance index entries in the same transaction as the corresponding revision and remove old head entries. Backfill existing contracts during installation updates. Keep the existing phrase, ranking, project scope and access rules. Search results link to the exact indexed revision.

The workspace search form can explicitly include archived projects. Direct project search links continue to open only active projects. Show those projects in the project filter while inclusion is selected, and identify archived project results. After clearing inclusion, remove a selected archived project from the filter and search the remaining scope. Apply the same current project, document and note permissions to archived matches and link clauses to their exact saved revisions. Archived clause results open for reading and are unavailable for the active-project comparison.

Offer optional start and end dates in workspace search. Both dates are inclusive in UTC. Use the current revision’s save date for contracts and clauses, the original posting date for internal notes, the creation date for projects, folders and clients, and the publication date for project template versions. Show the matched date when a date filter is used. Reject an invalid or reversed range without running the search. Keep project scope, visibility, archive opt-in and exact result links.

From version history, explicitly open a search scoped to one saved revision of one contract. Search that revision's clause headings and wording, including nested paragraphs, footnotes and resolved reference labels. Display its title and revision and link to each matched clause in that same revision. Keep search terms out of the address. Recheck the project and revision permissions for each search. The ordinary workspace search continues to use the current saved clause index.

An editor or reader can explicitly include named versions in workspace search. Match the current display label and the original snapshot name using the same words or quoted phrase as the ordinary search. Keep this option off by default. Group matches separately, show their contract, project and saved revision, and open the exact named entry in version history. Apply project and archive access to the snapshot itself. Apply governing law, internal review status and party role to the saved revision, and apply contract tags and source starter to its contract. A clause purpose filter limits results to clauses. Date filters use the day the snapshot was named in UTC. An inaccessible version contributes neither a match nor a count.

When the browser saves the current organisation’s search page for a history return, hide the results, counts, filters and selected comparisons. On restoration, reopen the search page with current access and clear the previous result set. A fresh search returns matches only within the refreshed scope.

**Acceptance.** Editors find a term in a clause and note. Find a linked definition by its heading and a quoted phrase from its wording. Open the saved clause, then remove its final definition link and check that a new search returns the clause without a definition match. Readers see no trace of restricted notes in results or counts. Find a resolved clause question by its original highlighted wording after that wording changes, then open its discussion and original revision. A reader sees neither the private question nor its snippet or count. Find the latest private answer with a quoted phrase, open its exact recorded decision and follow its clause revision. A reviewer, reader or editor without current project access cannot find or open that decision. Find a clause rationale by an active reason, open its recorded entry from search after a newer draft save, and confirm an earlier replaced reason remains in history. A reviewer with the grant can find the rationale. A reader or a colleague whose grant was revoked can neither find it nor open its link. Include archives and past revisions only on request. Search for a phrase shared by several projects and named versions. Select a client linked to multiple projects, then narrow to one project and a saved date. See only the permitted matches in the selected scope. A reader sees only clients linked to projects they can open. Submitting a client from another organisation or a client whose project access was removed produces no matches. After a reader loses their project grant, restoring the search page from browser history shows neither its old result and count nor the inaccessible project and client filters. On a given day, find matching visible records created or saved that day and exclude them when the date range falls entirely before or after it.

**Evidence.** [Current clauses, linked definitions, discussions, private decisions, clause rationale, archived and exact revisions, template versions and dates](../../tests/requirements/LNK-009/search.test.mjs), [opt-in named versions, project client filtering and revoked grants](../../tests/requirements/LNK-009/named-version-search.test.mjs), [law, review, role, tag, starter and purpose filters](../../tests/requirements/LNK-003/compare.test.mjs), [folder matches](../../tests/requirements/ORG-011/folders.test.mjs) and [client matches](../../tests/requirements/ORG-009/clients.test.mjs).

<a id="lnk-010"></a>

### LNK-010 · M0 · verified · Review the impact before moving a clause

Editors can move a clause by dragging its outline row or its heading on the sheet, in addition to [move commands](drafting.md#doc-002). While dragging, show where the clause will land and its new number. Before the drop is applied, if any reference will display a different number, keep the clause in its new place as pending, show the review in the right panel and list the affected passages in this contract with their current and new numbers, using [impact analysis](#lnk-002). Keep the sheet visible during the review and mark each affected reference in it with its pending number. Apply and save the order and reference labels only after confirmation with Enter or the panel button. Cancel with Escape and ask the editor to reopen the review if the draft changes while it is open. A move without affected references applies at once. The keyboard route uses the same review.

A drop before or after a heading places the entire branch alongside that heading, outside its descendants. Reject a drop inside the moving branch. Review each occurrence whose displayed label changes, including references in tables and references to other clauses displaced by the move. Preserve custom wording and defined terms whose displayed text stays the same.

Moving a clause keeps its identifier, wording, links and discussions. One undo restores the order, numbers and references together.

**Acceptance.** Drag clause 4 above clause 3. Before the drop is applied, see in the right panel that 8.2 will refer to 3 instead of 4 while the sheet stays readable. Confirm, find the new numbers in the sheet, outline and inspector, and undo both at once. Cancelling leaves the order unchanged. A screen reader user completes the same move with keyboard commands.

**Evidence.** [Branch and label changes](../../tests/requirements/LNK-010/move.test.mjs) and [move review in Chromium](../../tests/requirements/LNK-010/review.test.mjs).

<a id="lnk-011"></a>

### LNK-011 · M1 · draft · Track references between contracts

Editors can link a passage to a clause in another contract they can open in the same organisation, such as a statement of work referring to the master agreement. Store the destination by its stable clause identifier and contract, and display its current number. In the inspector name the contract of every incoming and outgoing reference, not only its clause number. Hovering an entry marks the referenced passage when it is in the open contract.

When an edit moves, renumbers, rewords or removes a clause referenced from other contracts, include those contracts in the [impact list](#lnk-002) and the [move review](#lnk-010). Mark the referring passages for review in their own contracts. Apply [current access](workspace.md#org-004) to referring contracts and their clauses. Exclude inaccessible sources from the impact list, review marks and totals.

The insertion menu offers contracts from every project the editor can open, then the clauses of the chosen contract, a link type and the wording. The wording is part of the referring contract, so everyone who can read that contract can read it. Keep the destination and its access separate from the draft: someone who cannot open the destination contract sees the wording alone, with no title, current number or review mark. An unavailable destination looks the same whether it was deleted or is closed to that person.

Each link remembers the saved revision of the destination that an editor last checked. The referring passage needs review when the number, heading or wording of the destination clause has changed since that revision, or when the clause was removed. It also needs review when a restored or edited passage names a clause number other than the one last confirmed. Replace only the destination's own number in the wording and leave other numbers as written. Show the changes, the stored wording and the wording with the current number. An editor of the referring contract confirms the change; the new wording is saved in the draft before the mark clears. Editing the destination contract never writes to the referring contract. Readers see the destination and no review mark. Exports, client copies and fixed revisions keep the stored wording. A new contract copied from a snapshot keeps the wording as a text variable and does not inherit the link. The wording is listed with the contract's text variables, where an editor can change it or insert the same link again.

If the other contracts cannot be checked, say so in the inspector and the move review.

**Proposal impact before acceptance.** From a pending individual or coordinated wording proposal, show the scope of that decision before committing it. Cover [editor proposals](drafting.md#doc-018), assistant edits and [coordinated corrections](assistant.md#ast-004), including scenario repairs and [memory impact](review.md#rev-016). Count actual substitutions, distinct clauses and agreements separately. Group the original and proposed wording by agreement and clause, show the expected effect when supplied and link to each saved location. Include only replacements in this decision. Held, rejected and unrelated suggestions must not inflate its scope.

Separately show which other clauses depend on these changes through recorded references or confirmed dependencies. Use the [impact direction](#lnk-002), following incoming links across accessible saved agreements. For each dependent clause show its wording, relationship, a shortest route to an edited clause and a practical check. Explain links between edited clauses without counting them again as unchanged. Deduplicate cycles and converging paths using project, agreement and clause identity. A reference can change how an obligation is understood even when its text stays the same. Never silently rewrite a referring clause or infer a change from repeated wording alone.

Calculate this preview locally without a model call, data transfer to a provider or a write. Check the current user, organisation, project access and saved revisions. Hide inaccessible material, including counts. Refresh on return and allow retry. Identify missing, changed, incomplete or unavailable evidence explicitly. Never present a failed scan as zero dependencies. This advisory view leaves the existing decision, disclosure, version and atomicity checks intact.

**Search for hidden effects.** From this preview an editor may separately ask for a [metered review](models.md#mdl-003) of the proposed wording against the other clauses of the agreements being edited. Consider the substitutions together. Look for changes in practical obligations, timing, limits, exceptions or available remedies even when the passages share no terminology or references. Use the full saved clause wording in those agreements, including schedules within the draft. Keep other agreements, private notes, rationales and chat history out. Identify the scope and candidate count. If there are no candidates or the whole input cannot fit, explain that locally without sending a partial request.

Show the exact request, destination, model, retention and maximum charge before a separate one-use confirmation. Require current editing, discussion and document review permission for every agreement. Bind the request to the substitutions, all saved revisions and grants. Refuse ambiguous or overlapping edits. Recheck before dispatch and withhold a superseded result after dispatch. Show any settled cost even if the answer cannot be used. Never send automatically when returning, refreshing or accepting.

Present each possible effect as a private hypothesis, separately from recorded dependencies. Identify the specific substitution, link to the affected clause at its reviewed revision and show a verbatim extract, why the provisions interact, what could change and what to check. Exclude edited clauses and recorded dependencies already covered in the review. Suppress repeats reached through other agreements locally so the model never learns about an outside path. Reject unsupported evidence. Distinguish an empty answer from failed analysis and from assurance that no risk exists. Closing the review discards undecided suggestions.

**Decide on each suggested dependency.** After comparing the passages an editor can confirm a specific dependency for the team or privately reject it. Show which clause depends on which and which agreements are involved before confirmation. The affected clause depends on the clause with the proposed edit. These decisions cost nothing and are independent of accepting the wording. Never change text, create a draft revision, include the link in client copies or disclose the model's private explanation. Remember a rejection for that editor and proposal on those saved versions. It must never create a visible edge or veto a colleague's decision.

Accept only a server-issued finding for the current actor and organisation. Recheck the generations, revisions, editing and discussion permissions of the reviewed agreements, including both endpoints. Refuse expired, altered, conflicting or stale decisions without a partial write. Make retries safe. Record actor and time. Permit an editor with access to both ends to remove an obsolete confirmation without deleting a manual reference or a different link. After removal, a replay of the original confirmation must not restore the edge.

Show confirmed links on the [map](#lnk-012) and refresh the local impact list immediately. Follow them automatically on later reviews, including indirect paths and cycles, without sending another model request. Keep stable clause identities through rewording, moves and renumbering. Flag changed wording for review. Never substitute a different clause by number. A missing or inaccessible endpoint supplies no live link, count or passage. Apply both projects' permissions even for a shared link and remove stored associations on project deletion. Respect every project's data grant when a [contract test](review.md#rev-016) follows the dependency. Preserve historical chains as reviewed.

**Acceptance for decisions.** Confirm one of two effects and reject the other. Reload and check the project graph, working draft map and a later proposal against the same clause. Only the confirmed dependency contributes. Change its wording and check the dependent clause again. Withdraw project access and verify that the other end disappears. Remove the confirmation and verify that earlier reviews remain historical and unrelated links survive. Replaying a decision or changing a reviewed version cannot create a second link.

**Acceptance for hidden effects.** Shorten a delivery deadline while a separate clause grants the customer longer to supply essential material. With no cross-reference, show the possible timing conflict with evidence and a concrete check. Omit an unrelated clause and avoid repeating a known link. Changing the substitution after pricing, changing a saved draft or losing permission invalidates the review. Reject a fabricated quote without losing the local preview. A fresh request can succeed.

**Acceptance for proposals.** Propose two edits to one clause and another in a linked schedule. Show three substitutions in two clauses and two agreements. A third clause referring to the schedule and another depending on it appear once each for review. A cycle terminates. Cancel and verify all versions are unchanged. Exclude a revoked project when reopening the preview. Confirm the set and verify that only the approved replacements were written.

**Acceptance.** Link SOW 1 clause 2.1 to MSA clause 4.1. Move 4.1 in the MSA and see SOW 1 in the impact review. Open SOW 1 and find 2.1 showing the new number and a review mark. An editor without access to SOW 1 sees no title, excerpt, review mark or count from it. Revoking access removes its contribution on the next request.

<a id="lnk-012"></a>

### LNK-012 · M1 · draft · Explore reference chains on a link map

Offer three modes on the same map. **Project** opens from the project menu with one collapsed card per accessible contract, including unconnected ones, and access to the [project summary](#lnk-005). Each card collects the visible references to other contracts. Expand contracts independently into named groups to see the exact clause endpoints.

**Clause** opens from the editor or a clause link with the selected clause and its direct neighbours in both directions. Reveal one more step on a chosen branch, filter by relationship type and collapse a branch without hiding another route to a shared clause. Keep the starting point marked. Preserve readable zoom as cards are added, including on Expand all. Only fit the full diagram on request. On return restore the selection, expanded branches, card positions, pan and zoom for that mode while its sources remain available. The graph and keyboard-accessible list expose the same paths.

Draw an arrow **from the referring clause to the clause it cites**. Use dashed outlines for document groups, distinguish links across contracts and identify unresolved wording. Following a chain must keep its starting clause identifiable, including across contracts, branches and cycles. Offer to isolate the selected clause and every clause reachable by following its outgoing references. Expand those contracts, keep each clause once, omit unrelated material and restore the overview on request. Route lines clear of intervening wording. Provide pan, zoom, fit and a way to reset the arrangement. Moving a card or a group only affects this map session. Never change the text, order or links. Show full clause wording in the expanded cards, allowing scrolling for long text. Choosing a card opens the complete wording, references, incoming links and any broken wording beside the map without moving the diagram. Offer the route back to the text and, for an enabled document chat, a way to discuss the clause in its own editor. From the project graph open that editor in a new tab, preserving the map. Only show this action where the user may edit and chat is enabled. Do not send text to a model by opening the map. An assessment of the whole chain is a separate, proposed action under [document chat](assistant.md#ast-005), subject to the permissions of every document.

Search by heading, number, short ID or remembered words throughout the authorised clause text. Reveal the result inside its contract even if collapsed. No embedding provider or network request is needed to search the loaded map. A lack of broken references is not evidence of legal adequacy.

**Impact** focuses on the consequences of a proposed or saved change. Keep unaffected branches out of the diagram. Separate actual replacements from unchanged terms that need checking and explain why each is included. Show one clause at a time in three columns. **Relies on** holds the clauses its wording refers to. **Selected clause** holds its number, [identifier](#lnk-014), heading and wording. **What to check** holds the clauses that refer to it, and then those affected through other clauses, with the route from [impact analysis](#lnk-002) and the number of clauses to check. Choosing any clause in either side column brings it into view in the middle. Offer a way back from the first step onwards, including when the map chose the starting point.

Name each clause by number and heading, and quote the words that make the reference. Mark the link type where it is more specific than a cross-reference. Show the direction in which an edit can affect other clauses, from the underlying wording through the selection to the clauses that need checking. In the three-column view, join each direct neighbour to the selected card with a continuous line. Highlight that connection on hover and keyboard focus. Keep indirect paths distinct and name the intermediate clauses. Include [references between contracts](#lnk-011) in both directions. Put them first in their column, with the contract named on the card. A link with an inaccessible contract adds no clause, mark or count.

Beside the columns, list every clause in document order with the number of its links and a mark on each that holds an unresolved link. Narrow this list by number, short ID or heading without changing the selected clause, its neighbours or the impact count. Clear the search to restore the list, including after no matches. Choosing a clause there starts from it. The arrow keys move through the visible list. Name the broken wording on the selected clause. Say so when a clause refers to nothing, or when nothing refers to it.

The map of the current contract opens in place of the sheet, from the editing toolbar, the View menu, the [command palette](interface.md#ux-004) or the clause shown in the inspector. It starts from the current clause, follows the working draft, including unsaved edits, and changes nothing in it. Links with other contracts come from their latest saved text. If they cannot be read, say so and keep the rest of the map. Treat a link to a defined term as a link to the clause that defines it. A clause opens in the text, and a clause of another contract opens in a new browser tab. Returning to the text restores the view, selection and scroll position. Show a reader the same map of the wording they can open.

The map of a project is a page in the project menu, open to everyone who can open the project. Open it from the contract map at the currently selected clause, including after following links to a different contract, where that saved clause is available. It shows the latest saved text of every contract, grouped by contract in the list, and changes nothing. When no starting clause is specified, Impact starts from the clause with the most links. Show a contract from another project only when it is directly linked with a contract of this project and the viewer can open it, and name its project. Check access again when the page is restored from browser history.

In Impact at 1024 px keep the three columns side by side. Below 900 px stack them with the selected clause first, without horizontal scrolling.

Filter the neighbours by [link type](#lnk-001). Offer the types present on the map, each with its number of direct links to and from the selected clause, once the map holds more than one type. **Relies on** then shows the matching clauses and says how many others are hidden. **What to check** puts the matching clauses first and keeps every other clause and the full count below them, because the filter must not shorten the list of clauses to check. The choice stays while the reader moves between clauses.

Mark [dependent wording](#lnk-013) and distinguish [confirmed semantic dependencies](#lnk-011) from written references in all three modes. Keep [suggested links](#lnk-005) visibly separate in the private review. Draw the arrow from the dependent clause towards the clause it relies on. Preserve the relationship when placing an unsaved working draft over the project map. Show a review warning when an endpoint's wording has changed since confirmation.

**Try wording before editing.** From a clause in the project or editor graph, an editor can privately try alternative wording for the whole clause and specify which party we represent. Keep the original alongside the alternative. Typing updates a local preview immediately. Trace both the terms it relies on and the clauses that depend on it, including indirect paths, cycles, confirmed dependencies and other agreements visible on this map. Highlight the starting point and affected clauses on the graph. Allow inspection of individual results without losing the alternative. Closing restores the ordinary map. Never save the experiment as a draft, link, message, proposal or revision.

Distinguish a possible loss of protection, a potential contradiction and a consequential edit to check. Show the actual change, the related passage and why it matters, with the next step. Distinguish local wording and reference checks from model findings. Avoid claiming a breach, a complete search or an absence of risk from a matching number, a link or an empty result. Flag broken references. Discard obsolete results when the input, role or source changes.

**Optional assessment.** Under the [review budget](models.md#mdl-003), offer one separately approved model assessment of the saved agreement and connected passages on this map. Require current editing, discussion, question and document review permissions in every contributing project. Show the exact input, scope, model, destination, retention and maximum charge before sending. Exclude unrelated agreements, private notes and internal identifiers. Recheck the saved versions, access, links and approval on dispatch and return. Refuse stale, incomplete or oversized requests without silently shortening the evidence. Bind findings to verbatim evidence from the alternative and the cited clauses. Show specific proposed wording separately from the contract. Support retry and disclose any settled charge when an answer cannot be shown. Neither typing nor inspecting results may dispatch a model request. Support [comparing alternatives](review.md#rev-018) in this same preview.

**Acceptance for trying wording.** Shorten a delivery period below an agreed preparation period. Show the changed term, a potential conflict and the clauses to review. Follow a result, change our role and restore the original without saving. If a broken reference blocks model review, identify its document and clause even off the visible path and keep local checks available. Check a hidden conflict with the model, reject invented evidence and withhold an obsolete answer. Reopen the saved text and verify that its revision, links and content are unchanged.

**Acceptance.** Open a project with two linked contracts and one independent document. Draw the arrows between visible cards even if the browser has yet to report their size, including during a wording preview. Expand both ends of a reference, reposition a contract, select a clause and read its full text without losing the layout. Find wording past character 320 in a collapsed contract. Inspect the result, close its details and check that the move changed no contract. On a five-contract map, follow a chain one step at a time by keyboard, switch to Impact and return to Clause. The same branch and zoom remain visible. Expand all and check that the zoom stays unchanged until Fit is requested.

In a project with three contracts, open the impact view from a payment clause and read which clauses it relies on and which change with it, including one in another contract. Choose that clause and see it in the middle with links of its own, then go back. Filter by definitions: the count of clauses to check stays the same. Reach the same clause by keyboard from the list of the project map. Open it in the text. Revoke access to its contract and reopen the map: no clause, excerpt or count from it remains, and the accessible links stay.

**Evidence.** [Links, defined terms, unsaved edits and missing destinations](../../tests/requirements/LNK-012/link-map.test.mjs), including the single-contract map and its link type filter in Chromium. [The project map](../../tests/requirements/LNK-012/project-map.test.mjs) covers shared clause identifiers, cycles, links between projects and revoked access. [Dependent wording](../../tests/requirements/LNK-013/dependent-wording.test.mjs) is marked on the map. Pending hypotheses stay in the private review.

<a id="lnk-013"></a>

### LNK-013 · M1 · draft · Mark wording that depends on another clause

Some wording depends on another clause without an explicit reference, for example where it qualifies, continues or limits that clause. An editor can select such wording within one paragraph, choose the clause it depends on and a relationship type from [link types](#lnk-001), and save the dependency. A clause cannot depend on itself. The same words can depend on several clauses.

Show the marked span on hover and in the inspector. The editor can adjust the start and end of the span by selecting other words in the same clause, change the destination or relationship, or remove the dependency.

Warn about dependent wording before its destination is removed, and then show the dependency as unresolved. Client copies and exports keep the wording without the mark.

A model can propose spans and destinations under the [link map rules](#lnk-005). Proposals stay visually distinct and have no effect on impact analysis until an editor confirms them. Include confirmed dependencies in impact analysis, the move review and the chain view. The move review lists dependent wording when the number of its destination changes. It does not change the wording.

**Acceptance.** Mark a sentence in 4.3 as qualifying 4.1 and adjust its span. Change 4.1 and find 4.3 in the impact list. Reject a proposed dependency and check that it never appears as confirmed. Undo restores the previous span.

**Evidence.** [Marking, adjusting, changing and removing a dependency](../../tests/requirements/LNK-013/dependent-wording.test.mjs), with impact analysis, the move review, the link map, unresolved destinations and a clean client copy in Chromium. Model proposals remain to be built.

<a id="lnk-014"></a>

### LNK-014 · M1 · draft · Identify a clause by a short ID

Give each clause a short ID that stays the same when the clause is moved, renumbered, renamed or reworded, so colleagues can name it without relying on its current number. Derive the ID from the stored clause identifier. It is unique within its contract. If two clauses would share an ID, lengthen both, so the shorter form still finds them.

Show the ID beside the clause in the inspector and on the [link map](#lnk-012). Typing it in the [command palette](interface.md#ux-004) finds the clause, in either letter case and with or without its prefix. Keep IDs out of the sheet, client copies and exports.

**Acceptance.** Note the ID of clause 4 and move the clause above clause 3. The inspector shows the new number and the same ID. Enter the ID in the command palette and open the clause. The client preview contains no ID.

**Evidence.** [Stable and distinct IDs, palette search and a clean client copy](../../tests/requirements/LNK-014/clause-code.test.mjs).
