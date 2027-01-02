[Home](../../README.md) / [Requirements](README.md)

# Interface and personalisation

See [OPS-006](operations.md#ops-006) for devices and accessibility and [DOC-012](drafting.md#doc-012) for document views.

<a id="ux-001"></a>
### UX-001 · M0 · verified · Choose interface language and appearance

Default to British English and support Russian. Store user language separately from contract language and governing law. Offer light and dark themes. Print preview uses actual document colours, including background, logo and styling.

The contract editor opens in light appearance. Users can switch its surrounding interface to dark and keep that preference for their account in the current browser. Apply the interface palette without changing the document or its selection. Translate the appearance control and the governing-law field label. Keep the saved governing-law value and the contract’s own colours in the editor and client copies.

On Home, a signed-in user can switch between British English and Russian. Remember the choice for that account in the current browser. Translate navigation, role labels, workload counts, activity summaries and feedback on Home. Translate the organisation landing page, including project creation and isolation controls. Translate project navigation and the contract list, including tags, favourites, shared pins, list and card controls and the blank draft form. Keep project names, contract titles, tag names and the law selection independent of the interface. Screen readers receive the interface language. Document titles, contract text, governing law and client export metadata retain their own values.

Use the selected language for the editor’s organisation switcher, including its confirmation, save and recovery feedback. Keep organisation names as entered.

Localise the editor’s client preview controls, revision label, accessible frame title and recovery messages. The document inside the preview uses the same saved wording, metadata and print rendering in either interface language.

Use the selected interface language in organisation search for filters, result labels, actions, counts and feedback. Search the submitted words as entered. Show stored project and contract names, excerpts and user-entered roles, with links to the same revisions in both languages. Apply the same permissions.

Use the selected language for the organisation’s [letterhead designer](templates.md#tpl-008), version history, controls, validation and save feedback. Display saved times in the interface language with UTC stated. Keep saved letterhead names and text as entered, and render the same client layout and sample document in either language.

Once a user signs in, use their selected language on every workspace page and in the contract editor, including dialogs, form feedback and saved times. Sign-in and invitations opened before sign-in stay in British English because no account is known at that point. Starter template titles, descriptions and clauses, contract wording, conversation answers, exported documents and downloaded reports keep their own language. Show error messages for internal faults to operators in English.

**Acceptance.** Switching to Russian and dark mode preserves the English original, jurisdiction, print colours, DOCX, PDF and reading position.

**Evidence.** [Account language, translated workspace controls and saved wording in Chromium](../../tests/requirements/UX-001/interface-language.test.mjs), [signed-in pages and the contract editor without English interface wording](../../tests/requirements/UX-001/russian-pages.test.mjs), [matching messages in both languages](../../tests/requirements/UX-001/messages.test.mjs), [theme, reading position and client PDF and Word output in both languages](../../tests/requirements/UX-001/appearance.test.mjs), [authorised search in both languages](../../tests/requirements/LNK-009/search.test.mjs) and [translated letterhead history with unchanged client rendering](../../tests/requirements/UX-001/letterheads.test.mjs).

<a id="ux-002"></a>
### UX-002 · M1 · draft · Discuss and translate independently of document language

Let users choose a conversation language or write naturally. Allow Russian explanations alongside proposed clauses in the contract language. On request translate a selection, section or document beside the original, with synchronised scrolling and clause anchors. Apply [processing controls](operations.md#ops-008) to reference translations.

**Acceptance.** Compare figures, numbering and terminology in a Russian discussion of an English clause. Mark translations stale after edits. Never replace or export the original with a reference translation.

<a id="ux-003"></a>
### UX-003 · M0 · verified · Use tabs and compare documents

Open contracts and revisions in internal tabs. Compare two documents side by side across authorised projects. Remember panel positions, editor preferences, active tab and document positions per user. Enforce [isolation](workspace.md#org-006) across organisations.

Opening a saved draft or an exact revision adds a tab for the current organisation and account in this browser. Retain up to 12 tab identifiers between visits. Request tab labels from the server with the current session and project grants before showing them. Remove entries the server confirms are unavailable. Keep each revision distinct from the working draft. An ordinary switch or close request keeps an unsaved draft open and explains that it must be saved first. After a successful save, the requested action is available again. Opening another browser tab leaves the current draft open.

Keep the tab strip in place with one open contract, and end it with **New tab**. A new tab is a page of the current project with the same strip and the project menu. It lists the contracts the user can open, those of this project first and the latest saved at the top, and narrows them by title or project name. When there are more than 50, say that only the latest are shown and that typing a name finds the others. It also leads to all contracts of the project and, for editors, to a new contract. Choosing a contract opens it in place of the new tab. Closing the last contract leaves a new tab, so the user stays among the contracts. Closing the new tab returns to the last open contract, or to the project when none is open. Unsaved changes hold the current contract open here as they do for a switch.

Remember whether the signed-in account shows or hides the desktop inspector in Write mode in this browser. Opening a linked clause, switching to Read or opening an inspector overlay on a narrow screen does not replace that choice. Restore the preference when the account reopens a contract. In desktop Write, resize the inspector with a draggable [keyboard-accessible separator](https://www.w3.org/WAI/ARIA/apg/patterns/windowsplitter/). Remember its chosen width for the same account across contracts in the browser. The responsive overlay uses its normal width. Adjusting the desktop width leaves the contract revision and selected text intact.

When reopening a contract tab, restore the last selected clause in this browser for the signed-in account. Store its stable identifier separately for a working draft and each fixed revision. An explicit clause link opens its own target. If a previously selected clause is absent, open the first available clause. Remembering a position neither writes a revision nor stores document text.

From an open contract, compare it with another authorised contract in the same organisation using its open tab. Keep the editor open while a separate browser tab shows two read-only copies side by side, with the project, governing law, clause numbers and exact saved revision on each side. Resolve working tabs to their current saved revisions and pin both versions in the comparison address. Stack the two copies in reading order on narrow screens. Open either original revision directly. If either source is unavailable, hide both copies. When the browser restores the comparison from its back or forward cache, keep the copies hidden until a fresh request rechecks both sources. Allow archived projects where the actor still has read access.

Inside an organisation, offer a link to the last active working draft or fixed revision from this browser. Remember the active tab separately for each account and organisation. Recheck the target’s current access before showing its title or opening it. Keep the workspace usable if browser storage is unavailable or the target can no longer be opened.

**Acceptance.** Compare an agreement and statement of work on desktop. Rearrange or switch between them on tablet. Reopen the last active fixed revision from the organisation workspace. Close the only open contract and choose another one from the new tab. Recheck permissions before restoring titles or text. Warn before closing unsaved work.

**Evidence.** [Tab limits, tablet switching, resume access, per-account position and inspector preferences](../../tests/requirements/UX-003/tabs.test.mjs), [comparison of fixed and archived revisions](../../tests/requirements/UX-003/contract-comparison.test.mjs) and [reading and responsive overlays](../../tests/requirements/OPS-006/read-view.test.mjs).

<a id="ux-004"></a>
### UX-004 · M0 · verified · Use shortcuts and the command palette

Open the palette with Cmd+K or Ctrl+K, including the same keyboard position on a Russian layout. Support search, section and tab navigation, undo, redo, version creation and preview. Display hints, shortcuts and role-appropriate commands. Offer touch equivalents on tablets.

The contract toolbar opens the same palette as the keyboard shortcut. In a document, filter its clause headings and numbers alongside available actions. Use the interface language for command labels, feedback and search. Find clauses by their original title or number and recognise both English and Russian clause prefixes. Use the arrow keys to reach results and Enter to run a command. Dismissing the palette returns focus to its previous control. Choosing a clause selects it in the outline and brings it into view. Editing commands require an editable draft, and print preview follows the contract's export access. Offer Split clause at an eligible caret and Merge with next clause when the current clause has a successor. Open the same confirmation dialogue as the toolbar and preserve the document selection until the editor confirms.

From a saved contract in an active project, Search this project opens workspace search with that project selected. Readers can use the command. The results retain [workspace search permissions](connections.md#lnk-009), including when a project-specific route is reopened after an archive or access change.

From a saved contract, the Print preview command opens the same [client preview](drafting.md#doc-009) as its toolbar control. Preview the most recently confirmed revision with the active clause and its saved letterhead. Enforce the same export permission.

The palette also finds other tabs already open in the current organisation’s [contract tab strip](#ux-003). Show the title and any fixed revision. Include only tabs whose access has been rechecked. Open the selected tab at its exact revision using the same unsaved-edit safeguard as the tab strip.

**Acceptance.** In both keyboard layouts, open the palette and reach a clause without a mouse. Restore focus on dismissal. Use the palette to open the saved client preview and switch to an authorised tab. Readers cannot edit. Shortcuts do not interfere with typing.

**Evidence.** [Keyboard and touch navigation, action permissions, unsaved edits and exact revision links](../../tests/requirements/UX-004/commands.test.mjs). [Russian interface controls](../../tests/requirements/UX-001/interface-language.test.mjs), [split command](../../tests/requirements/DOC-002/split.test.mjs) and [merge command](../../tests/requirements/DOC-002/merge.test.mjs).

<a id="ux-005"></a>
### UX-005 · M0 · verified · Start on a personal Home page

After sign-in show a card for each accessible organisation with a direct route to its workspace. Lead with documents awaiting my review and open questions. Show recent activity with document title, actor, change summary and time. A review count represents distinct documents awaiting the signed-in user, even across several findings. Label the scope of open questions. Selecting a count opens the corresponding filtered list.

Inside the organisation workspace, show up to six recent document saves from the viewer’s accessible projects, with one entry per contract. Show the recorded author, save time and whether the revision was created, edited, restored or reversed. Each entry opens the exact saved revision. Distinguish an empty feed from an unavailable feed.

Give each organisation its own card with the viewer’s role and a mark when it is isolated. Never combine activity or counts from different organisations in one list. Open the form for a new organisation from a button. Keep the interface language, two-factor status and sign-out in the account menu.

On Home, an organisation’s owner sees up to three recent contract saves in that organisation’s card, including when it is isolated. Each save opens the exact revision with its recorded author, action and time. Recheck ownership and project access in the activity read. Exclude archives. An organisation where the viewer is an invitee keeps the workspace entry without an activity summary. Distinguish an empty summary from an unavailable one.

Show the number of open starter and general drafting questions in the viewer’s editable drafts. The organisation’s question list groups unanswered and reopened questions by contract. Exclude answered, deferred and inapplicable questions from this count and exclude archived projects. Link each group to its working draft. On Home show this count only to the organisation’s owner. Inside its workspace, editors can open the same list within their project grants. Distinguish an unavailable count from zero. The same directory shows open clause flags separately to owners, editors and reviewers within their project grants. On Home show a separate count of those flags only to the organisation’s owner.

Show an internal queue of pending snapshot reviews that the signed-in owner or reviewer can act on. Count each contract once and list every pending snapshot under it with its revision and an exact link to the request. Include reviews the viewer submitted and disclose the overlap. Returned snapshots and archived projects leave the queue. On Home show the count only to the organisation’s owner. Inside its workspace reviewers see the queue within their current project grants. Distinguish an unavailable queue from an empty one.

When browser Back or Forward returns to Home, request it again before showing cards from an earlier visit. The cards use the current session, project grants, isolation settings and counts. Keep previous cards hidden when the browser restores the page from cache.

**Acceptance.** Two pending findings on one assigned document count once. Selecting an activity opens the relevant revision. Show a clear empty state for a new organisation. Keep each organisation’s activity and counts in its own card. Recheck access on opening and restoring Home. A failed load never looks like zero work.

**Evidence.** [Current activity, project scope and browser history](../../tests/requirements/UX-005/activity.test.mjs), [open drafting questions](../../tests/requirements/UX-005/open-questions.test.mjs), [clause flags](../../tests/requirements/DOC-013/open-flags.test.mjs), [reviewer access](../../tests/requirements/DOC-005/review-request.test.mjs) and [distinct agreements and unavailable review counts](../../tests/requirements/UX-005/review-queue.test.mjs).

<a id="ux-006"></a>
### UX-006 · M0 · verified · Navigate the editor from the left

Keep the document central. Switch the collapsible left panel between page thumbnails and a hierarchical outline. Highlight the current page or clause and support two-way navigation by keyboard, mouse and touch. Selecting an outline row brings the clause into view and places the caret at the start of its text in editing mode. Moving the caret into a different clause updates the selected row. Provide a separate route to projects without losing the document. Use current pagination for thumbnails and flag pending layout updates.

Tab enters the outline at the active clause. Arrow keys move keyboard focus between clauses, and Home and End reach the first and last entries. Activate the focused clause to bring it into view and place the caret in its first paragraph. Moving focus through the outline leaves the document selection in place until activation.

In the wide writing workspace, the outline starts open and the toolbar can collapse or expand it independently of the inspector. Preserve the active clause, text selection and visible position through the width change. In Read and on a narrow screen, opening the outline overlays the document.

Where the saved-revision PDF renderer is available and the author has export permission, offer a Pages tab beside Outline in the editor's left panel. Prepare the last confirmed revision on opening Pages. Label its revision and mark it pending refresh when the draft has unsaved changes or a newer revision. Keep the rendered pages until the author refreshes or leaves the editor. Switch between tabs without losing the current position. Keep Outline available while page preparation is pending or unavailable.

Render the thumbnail images from that exact PDF. Selecting a page opens its first clause heading, or the preceding clause if it continues onto the page. A page before the first heading opens the first clause. Moving to a different clause selects its first page in the displayed PDF when a matching heading is available. If the heading cannot be located reliably, keep the page image and identify the unavailable jump. On refresh after a clause moves, follow its stable anchor into the new pagination. Let keyboard users traverse page buttons with the arrow keys, Home and End and activate the focused button.

**Acceptance.** Select a page, switch to the outline, move a heading and return to thumbnails. Both views follow the same clause even after repagination. Collapsing the panel preserves selection and reading position. Activate the final outline row by keyboard and type in the selected clause immediately.

**Evidence.** [Keyboard traversal, reading position, touch navigation and return from the project](../../tests/requirements/UX-006/outline.test.mjs) and [saved PDF thumbnails, nested clause targets, pending edits and unavailable jumps](../../tests/requirements/UX-006/page-thumbnails.test.mjs).

<a id="ux-007"></a>
### UX-007 · M0 · verified · Inspect references alongside work in progress

The right panel has three tabs: **Clause**, **Questions** and **Checks**. Open on Clause each time the author opens a contract. Clause shows the current clause with its ID, then the clauses it refers to, then the clauses to check if it changes, followed by wording proposals, internal notes and rationale. When a clause refers to more than three others, show the first three and offer the rest on request. Always show a link that is unresolved or awaits confirmation. Questions holds the [drafting questions](review.md#rev-010) and shows how many are open. Checks holds the saved-revision integrity check. Show Questions and Checks only to people who can edit the current draft. When Clause is the only tab, omit the tab row. Each tab keeps its scroll position and unfinished input while the author uses another.

Opening a [linked clause](connections.md#lnk-007) or footnote shows it in Clause. Back returns to the previous tab with its draft message, scroll, selection and context. Use an overlay on narrow screens. Keep the panel and its controls inside the viewport when organisation or project names are long.

When a reference temporarily replaces the drafting tools, remember the tools’ scroll position until the inspection closes. Following another reference within the inspection keeps the original position. Restore the tools at that position on a wide screen and retain their unfinished field values through a resize.

**Acceptance.** With an unsent message, inspect two nested references and return to the same draft. Resize from a wide display to tablet without losing work. Switching organisations never carries over private panel content. Select a clause at 1440 × 900 and see its first outgoing and first dependent clause without scrolling the panel. Move between the tabs by keyboard. Open a reference from Questions and return to the unfinished answer.

**Evidence.** [Nested reference inspection, restored tool position and workspace switch in Chromium](../../tests/requirements/UX-007/inspector-continuity.test.mjs) and [linked-passage position and focus](../../tests/requirements/LNK-007/inspector.test.mjs).

<a id="ux-008"></a>
### UX-008 · M0 · verified · Choose how to start a contract

New contract opens a chooser with the [five creation methods](drafting.md#doc-001), one short example each and recently used authorised templates. Show the destination organisation and project before creating anything. Make unavailable methods clear during staged rollout. Do not select a different method silently. List up to three distinct available starter or project template versions previously used by the current account in this project, most recent first. Open the exact version for preview. Keep the shortcuts empty for a new user and exclude unavailable versions.

Open the project’s New contract chooser with examples for a blank draft, starter or project template, copy, import and guided interview. Link each available method to its existing drafting flow. Copy lists contracts with named snapshots in the selected project. Encode the exact template version in the shortcut and reject a stale URL rather than opening a different version. Leave the project unchanged when the editor cancels before creating a draft.

Use the selected interface language for the chooser, method descriptions, availability labels, recent version labels, blank draft form and copy source picker. Keep organisation, project, template and contract names as entered.

**Acceptance.** In M0 the blank, template and copy routes open from the same chooser. Import and interview remain visible as unavailable until [DOC-007](drafting.md#doc-007) and [AST-002](assistant.md#ast-002) are available. In a full installation all five routes work from the same chooser. A new user sees helpful examples without recent templates. A withdrawn template disappears and an old exact shortcut cannot silently open another version. Cancelling leaves no empty contract.

**Evidence.** [The five methods, cancellation, permissions and exact recent versions in Chromium](../../tests/requirements/UX-008/chooser.test.mjs) and [withdrawn versions, stale links and preserved source revisions](../../tests/requirements/TPL-001/template-availability.test.mjs).

<a id="ux-009"></a>
### UX-009 · M1 · draft · Explain suggestions in context

Underline text with a relevant AI suggestion. Click, tap or focus and activate to open the explanation, evidence, impact and proposed change. Use accessible labels and distinguish suggestions from references and team flags. For missing content, propose a marker at the nearest heading or a document-level question if there is no suitable anchor. Respect [prompt intensity](review.md#rev-010).

For [agent edits](assistant.md#ast-001), let the author locate each pending suggestion on the sheet from its conversation and inspect the exact removal and insertion alongside the saved text. Keep the diff and the explanation in the inspector. Preserve keyboard access to review and confirmation. Dismiss the preview on a decision, session switch, changed draft or departure from the chat. Mark stale passages clearly and never carry private decorations into client copies.

**Review a set of edits.** Render proposals inside the assistant's reply. Keep the surrounding conversation and the next message field available. Expand the first suggestion with its summary, affected clause, comparison and decision controls together. Show how many edits are still awaiting a decision. Let the author move between proposals, search their wording and explanations, or collapse the review at any time. Clearly distinguish an empty search from a completed review. A confirmed choice updates the count and advances to the next outstanding edit without confirming it. Keep previous decisions accessible with their status. Reviewing, navigating, searching and resizing must not send another request or change the agreement.

Keep the active suggestion and its underlined alternatives in sync when navigating. Once the user focuses an alternative on the sheet, a delayed scroll to the previous choice must not take keyboard focus back. Enter on the focused underline opens that proposal and its [acceptance preview](connections.md#lnk-011) is specific to that edit.

**Acceptance.** Typing retains focus. Opening an underline never applies an edit. A missing clause is discoverable without inventing source text. Resolving a suggestion clears its marker. Print preview, DOCX and PDF contain no review decorations.

<a id="ux-010"></a>
### UX-010 · M0 · verified · Keep the contract visually prominent

Use a restrained corporate style with the typographic hierarchy of a legal document. In light mode, use a soft blue canvas with white document and panel surfaces, navy headings and blue accents for actions, focus and selection. Apply the blue selection fill to the active contract tab, the current clause and the selected editor controls. Keep success feedback visually distinct. Use readable body type, clear clause numbering and consistent spacing. Keep toolbars compact and secondary controls visually quiet. Preserve [theme and print separation](#ux-001).

Use stronger type for the active contract tab and the current clause. Retain the visible keyboard focus outline when opening an internal reference.

**Acceptance.** On desktop and tablet, distinguish the active document, current clause, primary action and focused control without relying on colour alone. Verify the blue canvas and selection beside a white editor sheet. Check dense tables and long definitions at 200% zoom. Interface colours must not override a company’s printed letterhead.

**Evidence.** [Chromium editor layout and printed letterhead at desktop, tablet and 200% zoom](../../tests/requirements/UX-010/layout.test.mjs).

<a id="ux-011"></a>
### UX-011 · M1 · draft · Act on selected wording

Offer a compact selection toolbar and a full context menu on right-click, keyboard invocation or the touch actions button. Preserve the selection when opening the menu. Group actions by intent and expose only permitted operations.

Put **Quote in chat**, **Ask about selection** and **Compare** next to the selected words. Quote adds the exact passage to the [current question](assistant.md#ast-006) without taking focus away from the sheet. Ask about selection attaches the passage and focuses the composer. Choosing the highlighted passage from **+** has the same effect. These explicit actions confirm attachment only. Preserve the range while moving focus to the picker and let the user cancel without attaching anything. Compare opens the [clause alternatives](review.md#rev-018) directly, with the selected range marked in the clause. Make the full menu available here too, including editing an existing reference when permitted. Leave a route back to the same passage from an expanded comparison or [map](connections.md#lnk-012).

**From the sheet to a question.** Offer an editor with chat access **Quote in chat**, **Ask about selection** and [**New conversation with selection**](assistant.md#ast-005) in that keyboard order. Use Alt+F10 to focus the actions and Escape to dismiss them. On a tablet, confirm a quote beside the passage and leave the sheet visible. Open the overlapping panel for Ask or the new conversation form. On a wide screen show the panel alongside the sheet. Quote and Ask retain the current conversation and destination. Use the local question on first opening. None of these actions submits a question or requests a model preview.

Capture the passage at activation. If the conversation is still loading, finish that one request against the same saved revision or explain why it could not be attached. Never replay it after a failed load, cancellation or loss of access. Ask may focus a question that already includes the passage once. Preserve omissions, whole-clause attachments and specialist tasks. Explain any conflict and leave the previous scope intact. Adding a new passage invalidates any earlier model preview.

| Group | Actions |
| --- | --- |
| Understand | [Ask AI](assistant.md#ast-005), Explain, [Translate](#ux-002), [Show references](connections.md#lnk-007) |
| Draft | Rewrite, [Compare alternatives](review.md#rev-018) |
| Review | [Check my intention](assistant.md#ast-009), [Check legal basis](evidence.md#law-001), [Find contradictions](review.md#rev-017), [Attack this clause](review.md#rev-012) |
| Collaborate | [Add comment or mark for review](drafting.md#doc-013) |

**Acceptance.** Right-click a selected sentence without replacing the selection. Ask AI opens a session anchored to that sentence. Quote three passages in succession, remove the middle one and inspect both remaining passages by keyboard. A clause-wide check labels the wider scope before execution. Opening or dismissing the menu makes no model call or edit. Escape restores focus. Readers cannot rewrite text. Keep standard copy and paste available where permitted.

**Selection checks.** Delay the first chat load, quote a deadline and move the caret before the response. Only the captured deadline appears. Ask about another passage and type directly into the question. Repeat on a tablet and with a model preview open. Verify no submission, no change of destination and no change to the contract.

<a id="ux-012"></a>
### UX-012 · M0 · verified · Insert structured content with slash commands

At an insertion point, type / to open a searchable command menu. Support /heading, /clause, /definition, /reference, /table, /variable, /formula, /footnote, /page-break, /signature and /ai as their underlying features become available. Show English aliases with localised descriptions, keyboard navigation and a touch equivalent. Localise the menu title, search, empty state and toolbar and close controls. Match searches against both the stable English alias and the current interface description. Put an exact alias before description matches. Keep generated contract wording independent of the interface language. Open the corresponding editor or picker at the cursor. Keep the menu within the viewport and scroll the results separately from its search and close controls. /ai opens the assistant for the current context without automatically submitting text.

The first commands open the existing clause reference and footnote forms at a caret in an editable paragraph. Open the menu on a slash at the start of a paragraph or after whitespace, or through the editing toolbar. Keep the document unchanged while searching and on cancelling a form. Escape from the slash search inserts the typed slash and query as text. Escape from the toolbar-opened menu cancels it. Ignore slashes inside words, dates, fractions and web addresses.

While the menu is open, follow its original editing caret when the sheet scrolls or the viewport changes. Position the menu on a side with enough space for its search and close controls. Keep its results scrollable and retain the caret used for insertion.

The /variable command opens the text-variable form at the same caret as the editing toolbar, with a choice of new and already used variables.

The /table command opens the table insertion form from a clause paragraph. Choose a row and column count and whether to use the first row as headers. Insert the table after that paragraph. Cancelling leaves the paragraph and its cursor unchanged. The /page-break command inserts a manual break after the current clause paragraph. Move the caret to the next block and allow undo or selecting and deleting the break. Exclude the command from list items and table cells. From a clause paragraph, /signature adds an editable table for the party, name, signature and date, and puts the caret in the party’s blank field. The table survives saving and appears in client preview and editable Word. Undo removes the entire insertion.

From a clause paragraph, /clause opens the outline’s clause title form, including when the outline is collapsed. Save to add a blank clause immediately after the source clause and move the caret into the new body. Cancel to leave the contract unchanged and return to the original caret if the draft has not changed. Undo removes the new clause as one action. If the desktop outline was collapsed when the title form opened, collapse it again after confirmation or cancellation.

From a caret inside a clause, /heading opens its title form with the saved or currently edited heading. Use the same change history and undo as the outline rename control. Keep the body text and clause identity, restore a collapsed outline when the form closes and return to the original caret.

From a clause paragraph, /definition opens a term and meaning form. Saving adds a clause immediately after the current clause and inserts the term at the original caret as a link to the new definition. Undo reverses both changes together.

**Acceptance.** Insert a definition and link to it with /reference. Undo the insertion as a single action. Escape permits a literal slash, and typing dates, fractions or URLs does not unexpectedly invoke a command. Scroll the sheet while the menu is open and insert a reference at the original caret. Hide unavailable actions and enforce permissions on execution.

**Evidence.** [Placement after scrolling and resizing, keyboard and touch insertion, permissions, literal slashes and undo](../../tests/requirements/UX-012/slash.test.mjs), [localised aliases](../../tests/requirements/UX-001/interface-language.test.mjs), [table insertion](../../tests/requirements/DOC-002/tables.test.mjs), [manual page breaks](../../tests/requirements/DOC-009/page-break.test.mjs) and [text variables](../../tests/requirements/TPL-004/text-variables.test.mjs).

<a id="ux-013"></a>
### UX-013 · M1 · draft · Use natural language in the Command Centre

**Help in context.** Answer “How do I …?” in [chat](#ux-016) from the controls available in this installation, in the user's language. Give the shortest route and offer to open it at the current selection. Use the same authorised actions as the editor. Product guidance works without an external agent, model call or access to contract wording. An explanation, opening a control and confirming an operation are separate actions. Recheck availability at each step.

**Acceptance for help.** Ask how to save a reusable template. Locate the relevant control without saving anything or losing the unsent draft. If the feature is unavailable, say so without inventing a route. If access changes before opening the control, withhold the action and any restricted details.

Extend the [command palette](#ux-004) with English and Russian requests for navigation, search, comparisons and permitted actions. Show interpreted scope, filters, revision selection and proposed operation. Clarify ambiguous terms such as active contracts when status is not recorded. Use [workspace search](connections.md#lnk-009) and current permissions. Link results to evidence and distinguish verified absence from incomplete review. Prefer local lookups for structured queries. Preview changes and require confirmation for writes. Apply [budget controls](models.md#mdl-003) before model calls.

**Finding a destination.** Make the active organisation, project and agreement identifiable and switchable from the editor even when both side panels are hidden. Use the same authorised destinations for visible navigation, keyboard commands and [chat requests](assistant.md#ast-001). Qualify duplicate names with their parent. Offer to open a result at its cited revision in another [tab](#ux-003). Preserve the original selection and unfinished question. Changing location never carries private chat context into another agreement.

**Editor switcher.** Offer a compact switcher beside the project name. Search the current organisation, projects represented by authorised open tabs and their contracts. Include fixed revision numbers, mark the current contract and offer the existing contract browser for other destinations. Disable navigation while edits are unsaved. Open switcher destinations in another browser tab to keep a pending message in place. Escape returns to the trigger without closing the inspector.

**Navigation trial.** Test the same searchable tree in two positions. Open it from the path above the agreement or pin it to the left independently of the outline. Expand organisation, project, folder and agreement in order. Mark the current destination in words and keep its branch open when pinning or returning. Reuse [quick search](#ux-021) and [tab safeguards](#ux-017). Compare the two placements before choosing a permanent default.

**Proposed cross-organisation preview.** Keep each organisation’s editable tabs separate. An isolated organisation opens in its own workspace. Its contents never appear in a combined tree. Where [sharing and access](connections.md#lnk-008) permit it, offer a read-only preview of a specific saved revision from another organisation. Show the organisation name and a persistent **Preview only** label, with colour as an additional cue. Enforce read-only access on the server. To edit, switch explicitly to the source organisation, recheck access and open its working draft. A preview never grants copying, quoting into the first workspace or access by its assistant.

**Acceptance for navigation.** Find identically named agreements in two projects with either tree position by keyboard and touch. Return to the original tab and its caret. Preview another permitted organisation’s agreement and try an edit. No write occurs. Enabling isolation or losing access clears the affected preview, labels and cached matches. The original draft stays open.

**Acceptance.** Find agreements missing liability caps, payment periods over 30 days and clauses the user flagged for client discussion. Compare termination terms across the selected company’s confirmed active agreements. Distinguish business from calendar days and missing data from a negative result. Do not mix isolated organisations, broaden permissions or make changes on an ambiguous request.

<a id="ux-014"></a>

### UX-014 · M0 · verified · Work from one editor toolbar, menus and a status bar

Keep at most three bars above the sheet: the workspace bar, the contract tabs and one editing toolbar. The project name in the workspace bar links back to the project. The Crossclause name leads Home. Show the contract title in its [tab](#ux-003). A button at the start of the workspace bar shows and hides the [project menu](#ux-019). Keep a **Link map** button in the editing toolbar that opens the [map](connections.md#lnk-012) and returns to the text. On a phone the map is in View. Place a **File** menu and a **View** menu at the start of the editing toolbar. File offers Save version, Versions, Contract details, Tags, Download and Client preview. Page setup appears in File once [print settings](templates.md#tpl-002) are editable from the editor. View offers Write, Read and Structure from [document views](drafting.md#doc-012), [sheet appearance](#ux-015), the outline and inspector toggles and the [link map](connections.md#lnk-012). An **Insert** menu holds contract references, footnotes, variables, tables and the slash-command list. Clause links, emphasis, lists, split and merge remain toolbar buttons. Show the current view name on the View control. Keep undo and redo as toolbar buttons with the standard shortcuts. Keep the localised clause count and all available move controls visible within the outline at tablet and desktop widths. Truncate long organisation or project names in the workspace bar before they overlap navigation. From 1024 px keep the editing toolbar on one line in either interface language. Below 1280 px, and beside the project menu up to 1500 px, its link map, preview and download buttons show icons, with their names in tooltips and for assistive technology. On a phone keep the toolbar on one line with File, View, undo, redo, Insert and Format. Format holds clause links, emphasis, lists, split and merge. Use icons with accessible names where the labels do not fit. Preview and download are in File, and the outline, right panel and interface theme are in View. Keep every control of both bars within the screen.

Because the draft [saves automatically](drafting.md#doc-003), File offers no plain Save. Save version records a named version through [version labels](drafting.md#doc-014). Versions opened from File lists named versions first and lets the user expand the saved revision history, including each revision's author and time.

For stored contracts, Save version opens the naming form for the confirmed revision shown when the editor chose the command. Show the new name immediately in Versions after a successful save, even if a colleague has since changed the draft. Disable the command until pending changes are saved. Omit it for fixed copies and users without editing access. Download uses the existing Word export checks. Client preview follows the same access rules as the existing preview.

Contract details shows the full title, governing law, contract language, type, client, folder, review status and tags. It is a read-only summary of the fields the viewer has permission to see. Editors change them through its links. Contract details describes the current draft. From a fixed revision, label the link accordingly. Use the recorded document language, transaction type and other party from the private drafting brief only for current editors. Never infer these from the interface language or unrelated project clients. Use the same review visibility as the project list. Show the complete folder path, distinguish missing values from unavailable data, keep the remaining details when tags or the folder fail to load, and link editors to the existing settings, folder and tag controls.

Show a single-line status bar below the work area. It holds the save state and last confirmed save time, the revision number with a link to Versions, the [colleagues in the draft](collaboration.md#col-002), the current clause and, for users with [access to private drafting questions](review.md#rev-011), the number of open questions. Omit the question count when access cannot be confirmed. Choosing the open-question count opens Questions in the right panel. Show the save state only in the status bar. Keep the status bar visible from 1024 px. Below 1280 px shorten its labels, truncate the clause title and keep the full text in a tooltip rather than hiding items. Below 1024 px keep the save state with its last confirmed time and move the rest into View. Count the same unresolved, reopened and changed-answer questions as the [open-question directory](review.md#rev-010). Show the last confirmed save time during retry or reconnection. Show that the live draft is reconnecting in the status bar when the current revision is saved. Keep export progress in the toolbar and preserve any save error in the status bar. Keep contract metadata and linked annotations with the draft heading.

**Acceptance.** At 1280 × 800 and 1024 × 768 the editor shows no more than three bars above the sheet and one below it. Choose Read and then Structure from View, return to Write and keep the caret. Save version from File, find it at the top of Versions and see every intermediate revision after expanding the list. Go offline and see the status bar change without losing focus. Open another contract of the project from a new tab, open the link map from the toolbar and return, then go Home by the Crossclause name. A reader opens the permitted Contract details and sees no edit controls or private question count. Russian labels fit without wrapping the toolbar at 1280 px. At 390 × 844 the toolbar takes one line in English and Russian, and every command remains reachable. Interrupt the live draft connection while the revision is saved. See the reconnection message and last confirmed UTC time below the sheet, and continue at the same caret when returning to Write.

**Evidence.** [File commands, view switches, draft status, screen widths, both languages and reader permissions](../../tests/requirements/UX-014/file.test.mjs) and [new tabs and ways out of a contract](../../tests/requirements/UX-014/open-contract-browser.mjs).

<a id="ux-015"></a>

### UX-015 · M0 · verified · Choose the sheet appearance while editing

The sheet starts light. In Write and Read an author can switch the sheet to a dark reading appearance from View. Store the choice for the account in the current browser, separately from the [interface theme](#ux-001). Apply it to the sheet in every contract this account can open, including read-only revisions. A different account on the same browser starts with its own preference. If browser storage is unavailable, the change applies for the current editing session. Derive dark sheet colours from the document styles so that headings, numbering, links, highlights and tables keep their distinctions and contrast.

The dark sheet is a screen preference only. Client preview, page thumbnails, print, PDF and Word output always use the document’s own colours and letterhead. Comparisons and review highlights remain distinguishable on both sheets.

**Acceptance.** Switch the sheet to dark in Write, open the client preview and download a PDF. Both show the light document. Reopen the contract in the same browser and find the dark sheet. Check text, links, tables and review highlights at 4.5:1 or better on the dark sheet. Change the interface theme and retain the sheet choice. On the same browser, open the contract as a second account and check its own sheet choice. Changing the sheet creates no revision.

**Evidence.** [Account-scoped sheet appearance, contrast, thumbnails and client exports](../../tests/requirements/UX-015/appearance.test.mjs).

<a id="ux-016"></a>

### UX-016 · M1 · draft · Switch the right panel between clause tools and chat

**Assistant preferences.** Let authors choose independently whether the assistant initiates a conversation, shows a brief update on opening chat and highlights a recommended option in a comparison. A briefing is opt-in. Summarise only new, permitted events in the selected period, link to their evidence in [Overview](review.md#rev-019) and omit empty greetings. Keep the composer and draft intact. With recommendations off, retain the alternatives, consequences and mandatory warnings. With them on, explain the fit to the author's goal and when the recommendation would change.

Keep inexpensive local checks available while writing. Treat continuous local model review as a separate option. Let authorised users inspect the active model, relevant memory, data scope, trigger and spending limits on demand. [Automatic checks](assistant.md#ast-001) require separate permission for the destination and cost, including a remote provider charging nothing. A preference for proactive messages never grants that permission.

**Acceptance for preferences.** Disable interruptions and enable a briefing. Save several changes, open chat and follow one update without dispatching a new request. Disable the briefing and confirm the same events remain available in Overview. Compare alternatives with and without a recommendation. Neither switch changes the company limits or permits sending text.

Add **Chat** as a fourth tab beside Clause, Questions and Checks in the [right panel](#ux-007). Chat holds the [scoped chat session](assistant.md#ast-005) alone. Show the switch above the panel content and keep its position the same in every tab. Each tab keeps its scroll position, unfinished input and selection when the user switches. Opening a reference from the sheet switches to Clause and returns to Chat on Back, following [inspector continuity](#ux-007). Dropping wording into Chat offers it for [explicit attachment](#ux-011). Dismissing the offer leaves the question and references intact.

**Focus on opening Chat.** When the author opens Chat from the toolbar, focus its tab for keyboard navigation. If the author moves to the divider, message field or another control before the panel finishes opening, leave focus on that control.

**Acceptance for keyboard focus.** With a question in progress, reopen Chat and immediately focus the divider. Home sets the panel to its minimum width and keeps the question visible. With focus on the Chat tab, Home still selects Clause. Returning to Chat restores the same draft.

**Interactive answers.** Choose a supported view that fits the question. Use a comparison table for terms, a chart for comparable figures, a map for dependencies or a list for findings. Keep the conclusion readable in text. Each item opens its supporting passage or record at the cited version. Preserve the question and view settings on return. Use application controls and validated data. Never execute code supplied in a model answer.

**Acceptance for answers.** Compare three agreements in chat, sort by payment period and inspect a source clause. Keep a missing deadline distinct from zero days. Return to the sorted comparison without another charge. If a chart cannot be rendered, keep the underlying values and citations available.

**Contract and chat.** In desktop Write view, offer **Contract and chat** beside the open documents and within Chat to temporarily hide both the project menu and the outline. Show the agreement and a wider right panel side by side. Offer a clear return to the previous layout, keeping the original visibility and inspector width preferences intact. Give the divider a visible grip and explain how to resize it. Support dragging, keyboard adjustment and a reset. Remember the preferred focus width separately for the same account. Keep the agreement readable when the viewport narrows. Keep the current clause, selection and unfinished chat message. A reference opened during this task can return to the same chat. Leaving desktop Write restores normal panel behaviour. On smaller screens use the existing overlay, with a route from a highlighted passage back to its explanation.

**Chat first.** Keep the message history and composer together. With no saved width, give Chat more space than the ordinary clause inspector on desktop. Respect a manually chosen width. Make the current destination, selected clause or document, and use of history visible before sending. Let the author ask a follow-up or request an edit from the same composer. Keep model settings and [legal research](evidence.md#law-007) on demand. Never send an unsent message, earlier exchange or saved link as a side effect of switching tools.

Keep the conversation picker, new conversation, search, sources and layout controls in a compact header. Open search on request and return to the full conversation on dismissal. Give the thread the remaining space above a multiline composer. At the narrowest desktop panel width and a window height of 720 px, the ordinary question field and its action stay visible while the messages scroll. Show the current saved context even on a narrow panel. A long request, a disclosure or a specialist form may scroll within the composer.

**One place to ask.** Keep one visible composer for [local and model requests](assistant.md#ast-005). Keep their drafts separate. Show the current destination, quotes and any wider scope the chosen task needs. Offer a relevant next action beside the answer or selected text. An editor can ask what changed, see the matching passages and return to the question, or take a finding into a comparison without finding a specialist tool first.

Keep **Tools** as a keyboard-accessible shortcut to the same permitted operations. Describe actions by the question they answer, with familiar names available in search. Offer [direct access to the overview](review.md#rev-019) outside chat, even without a model. Show the current task and let the author dismiss a suggested action or return to local questions. Opening or dismissing Tools preserves the conversation, draft and document. Escape closes the menu before the panel. Keep request preview and explicit dispatch separate.

**Editor tools.** From chat, search the available actions by name or purpose in English or Russian. Group model tasks, contract review and navigation. Include local checks, questions, the map, tests, scenarios, company experience, negotiation, deal evidence, history, sources and preview where available. Open wording comparison for the current non-empty clause directly from chat when the author can edit it. Keep local tools accessible without model permission. Explain temporary restrictions. Open full pages separately so an unsent question survives. Use the same checks and controls as direct entry. Highlight a suggested action as the author types without submitting their message.

**Working from chat.** Use one compact [plan](assistant.md#ast-001) in the thread for a multi-step task. Show the current step, the next decision, [running costs](models.md#mdl-004) and Stop. Expand individual steps for their sources, model choice, reasoning depth and permissions. Return to a result or its cited clause without losing the unsent message. Keep specialist forms and full comparisons available on demand.

The panel can move to the left or right edge of the work area. Remember its side and width for the account in the current browser.

The [local assistant](assistant.md#ast-005) can run without a model provider. When it is switched off and no other chat service is available, keep the conversation tab closed. Give editors a Chat control on the desktop and tablet toolbar that explains the server setting and who can enable it. Opening this explanation must not create a conversation or request its history. Omit it for read-only users and fixed revisions.

**Acceptance.** Type an unsent message in Chat, open a nested reference from the sheet and return to Chat with the message intact. Drag a selected sentence into Chat and cancel the offer. Repeat and confirm to see the sentence attached with its clause number. Move the panel to the left, reload and find it there. With chat disabled, open the explanation by keyboard and dismiss it without losing the current selection.

<a id="ux-017"></a>

### UX-017 · M1 · verified · Keep several projects open in parallel tabs

Let an author keep contracts from different projects of the same organisation open as tabs and switch between them without losing each tab’s view, position and panel state. Show the project name in each tab’s tooltip and in the workspace bar for the active tab. Apply [tab retention and access checks](#ux-003) to each tab.

When open contracts share a title across projects, show the project beside each title in the tab strip, including on touch screens. Shorten long contract titles before clipping a short project name. Include it in the accessible names for switching, comparing and closing those tabs. In the [command palette](#ux-004), show and search by project name for every open tab offered as a destination. Keep the revision number with a fixed copy. Obtain project names with the same scoped lookup as contract titles. Keep the persistent tab list limited to identifiers. Hide other tabs while rechecking access on focus and on return from the browser’s history cache. If the lookup fails, keep the current document open and retry on the next focus.

When an author switches contracts through the tab strip or command palette, remember each document's Write or Read view, collapsed outline, desktop inspector visibility and selected panel in that browser session. Restore a text caret in the same clause of the same saved revision without moving keyboard focus. Keep the position separate for each account, organisation, working draft and fixed revision. Save only identifiers, revision, cursor position and view settings. Exclude wording, labels, selections, chat messages and unsaved answers.

An explicit clause or annotation link takes priority. When the revision changes, use the [usual clause position](#ux-003) instead of a stale text offset. Skip unavailable panels, transient overlays and dialogs. Ignore invalid or unavailable browser storage. Discard the session position when a tab closes or loses access. Remembering a position must never save a document revision.

**Open question.** Whether tabs from different organisations may share one window. Option A keeps one organisation per window and asks the author to open another window for a second organisation. Option B allows mixed tabs, marks each with its organisation colour and name and asks for confirmation before pasting text from one organisation into another. Either option must preserve [isolation](workspace.md#org-006).

**Acceptance.** Open contracts with the same title in two projects. Identify each project on a tablet and switch by project name using the keyboard. Move the caret in each and switch back and forth. Both keep their positions and panels. Revoke access to the other project and return to the editor. Its name and tab disappear from both the strip and the palette, leaving the current contract open.

**Evidence.** [Project names, keyboard and touch navigation, access checks and revocation in Chromium](../../tests/requirements/UX-017/project-tabs.test.mjs) and [per-document carets, views, panels, stale revisions and explicit links in Chromium](../../tests/requirements/UX-017/restore-tabs.test.mjs).

<a id="ux-018"></a>

### UX-018 · M1 · draft · Dictate messages and decisions

Offer dictation in the same composer during the [drafting interview](assistant.md#ast-002). Let authors choose an approved speech model independently of the model that drafts the contract. Before recording, identify where audio will go, applicable retention and any charge under [model controls](models.md#mdl-003). Indicate when the microphone is active and provide Stop and Cancel. Never start recording on opening a draft. If permission is refused or transcription fails, preserve the typed draft and its quotes. Never fall back to another destination automatically.

Let an author dictate into the chat, a comment, a note, a [rationale entry](drafting.md#doc-019) or a [proposal](drafting.md#doc-018) reason. Show editable text in the field as the author speaks, without spoken replies. During silence or an explicit pause, let the author correct or delete text and move the caret. Resume at the current caret, preserving text on both sides. Late results may update only the untouched provisional text for that utterance in the original field. Never restore deleted words, move the caret away from a manual edit or insert cancelled speech. Only an explicit Send or Save submits the text.

Recognise mixed Russian and English speech and the conversation language from [UX-002](#ux-002). Normalise spoken references into the forms the contract uses, including proposal numbers such as №14, clause numbers such as 4.4, amounts, percentages, periods and dates. Mark a recognised reference so the author can check it, and keep the spoken words available until the message is sent.

A dictated decision never takes effect from speech alone. Display the recognised proposal numbers with their clauses, as in the [batch confirmation](drafting.md#doc-018), and apply them only after a visible confirmation. If a number is ambiguous or matches no open proposal, ask instead of guessing. Use only a speech service allowed by the organisation’s [external processing policy](operations.md#ops-008), show which service is active and discard application audio after transcription by default. Allow temporary local playback only if the author requests it and policy permits it. Clear all temporary audio on send, save, dismissal, cancellation, loss of access or failure. Disclose any provider retention separately.

**Acceptance.** Dictate “Payment is due immediately after delivery” in chat, pause, replace “delivery” with “acceptance” and delete “immediately”. Place the caret before “after” and dictate “thirty days”. Even if the final transcript of the first phrase arrives late, the draft reads “Payment is due 30 days after acceptance”. Stop leaves it unsent until the author selects Send.

Dictate “accept fourteen and eleven, hold thirteen” and see №14 and №11 with their clauses for confirmation and №13 left open. Dictating a number that matches no open proposal asks which one was meant. Dictate a reason mixing Russian and English with “four point four” and “thirty days”, and the saved text reads 4.4 and 30 days. With speech processing disallowed by policy, the dictation control is unavailable and says why. With text chat enabled alone, verify that microphone access is never requested. End a short speech allowance mid-sentence and verify that streaming stops, previously edited text survives and no application audio remains after sending.

<a id="ux-019"></a>

### UX-019 · M0 · verified · Move between workspace sections from a side menu

Show one side menu on every organisation and project page. Keep the menu to one level at a time. In an organisation, list projects, search, [memory and rechecks](workspace.md#org-005) for owners and editors, contracts awaiting review, open drafting questions, notifications, the client directory and letterheads. Group the company profile, members and security under management, and link back to the organisation directory. In a project, list contracts, folders, the [link map](connections.md#lnk-012), templates, project search, clients, access and settings, and link back to the organisation. Contract pages outside the editor use the project menu and keep their own link back to the contract. Pages opened from the version history or the contract settings link back there. The editor shows the project menu to the left of its [outline](#ux-006), so that moving to another section does not require leaving the contract first.

List only sections the current role can open. The menu grants no access: every page checks permission again. Mark the current section in text weight and colour and for assistive technology. Show the organisation and project names in the top bar as links to their pages. The Crossclause name leads Home. Keep notifications one step away inside a project.

On a wide screen the user can hide the menu and show it again. Remember that choice in the current browser. The editor keeps a choice of its own. From 1440 px its menu stands beside the text. On a narrower screen it stays closed and opens over the page from the button in the workspace bar. A link in it, Escape or a click outside closes it. Leaving with unsaved text brings up the browser’s warning. On other pages, below 1024 px keep the menu closed and open it with a button above the page content. Leave the menu out of printed pages. Use the account’s [interface language](#ux-001).

**Acceptance.** An owner reaches every organisation and project section from the menu, and the current section is marked. A reader sees no management, review, access or settings entries. Readers and reviewers cannot open the private memory dashboard, even with its direct address. Hide the menu, reload and find it still hidden. At 390 px open the menu by keyboard, follow a link and arrive with the menu closed and no horizontal scrolling. In a contract, open the menu, go to the folders of the project and come back. Hide the menu in a contract, reload it and find it still hidden there and still shown on the project page. The sign-in pages have no side menu.

**Evidence.** [Sections for every role, the remembered choice, narrow screens and the editor in Chromium](../../tests/requirements/UX-019/menu.test.mjs).

<a id="ux-020"></a>

### UX-020 · M0 · verified · See what needs attention in an organisation or project

Open an organisation on an overview of its work. Show how many contracts await the viewer’s review, how many drafting questions and clause flags are open, how many links lead to a removed clause and how many contracts the viewer can open in active projects. Each waiting count links to its full list. Below the counts name up to six contracts that need attention, with the project and every reason. Put contracts awaiting review first, then open clause flags, then broken links, then drafting questions. Each reason opens the exact snapshot, note, clause or draft. State how many further contracts are waiting. List active projects with their number of contracts, the date of the last save and the number of contracts that need attention.

Use the counting and access rules of the [review queue and question directory](#ux-005). Count a broken link in the latest saved text of each contract the viewer can edit in an active project. Include a [link to another contract](connections.md#lnk-011) when the viewer can open that contract and its clause was removed. Leave out a link whose destination the viewer cannot open, without mentioning it. The question directory lists every broken link by contract, with the clause that holds it and the link’s wording, and opens that clause. Owners and editors see this list.

Show only counts the current role can act on. A reader sees contracts and projects without waiting counts. Mark a count that failed to load as unavailable and never as zero. Do not say that nothing needs attention while any count is unavailable.

Show project contracts as rows with aligned columns for title, type, internal review status and last save. Name the author and date of that save. Give each review status its own label and icon or surface, so colour is never the only signal. Keep the list and card choice, [filters](workspace.md#org-003), [favourites and pins](workspace.md#org-012). Place contracts before the form that creates a draft. On a narrow screen stack each row without horizontal scrolling.

**Acceptance.** Submit one contract for review and flag a clause in another. The overview counts both and each reason opens its source. Remove a clause that two contracts refer to: both links are counted, listed with their clauses and disappear once the wording is repaired. A reviewer sees no drafting question or broken link count and a reader sees no waiting counts. When the review queue fails to load, its count reads as unavailable. An editor with one project grant sees neither the name nor the contracts of another project. The project list shows the type, status, author and date of each contract, and at 390 px it fits the screen.

**Evidence.** [Counts, reasons, roles, a failed queue and both screen widths in Chromium](../../tests/requirements/UX-020/overview.test.mjs) and [broken links across contracts, roles and an archived project](../../tests/requirements/UX-020/broken-links.test.mjs).

<a id="ux-021"></a>

### UX-021 · M0 · verified · Jump to a project, contract or section

Open quick search from the top bar of every page with the [side menu](#ux-019), or with Cmd+K or Ctrl+K, including the same keyboard position on a Russian layout. The editor keeps its own [command palette](#ux-004) on that shortcut.

Before typing, list the contracts and projects with the latest saves, then the sections of the open project and its organisation. Typing narrows contract titles, project names and section names by every word, in any order and in English or Russian. A contract also matches by its project’s name, which appears beside its title. Show at most eight projects and eight contracts. Searching inside the text stays with [workspace search](connections.md#lnk-009), which is one of the sections.

List only sections the current role can open, and only projects and contracts in active projects that the viewer can open. Check access again for every search and when a result opens. Keep the typed words out of page addresses. When projects and contracts fail to load, say so and keep the sections available.

Use the arrow keys to reach a result and Enter to open it. Enter in the search field opens the first result. Dismissing the search returns focus to the previous control. Use the account’s [interface language](#ux-001). On a narrow screen the button shows its icon and the page does not scroll sideways.

**Acceptance.** From an organisation page, press the shortcut on both layouts, type part of a contract title and a word from its project name and open the contract with Enter. A colleague with one project grant finds neither the name nor the contracts of another project. After access is revoked, the next search leaves the project out. An archived project is not listed. A reader sees no access or settings sections. When the lists fail to load, the sections still open.

**Evidence.** [Keyboard use, roles, revoked access, archived projects and a failed list in Chromium](../../tests/requirements/UX-021/quick-search.test.mjs).
