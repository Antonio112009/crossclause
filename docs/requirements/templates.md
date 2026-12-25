[Home](../../README.md) / [Requirements](README.md)

# Templates and presentation

<a id="tpl-001"></a>
### TPL-001 · M0 · verified · Create and choose a contract template

Editors start from scratch or reuse selected headings and structure from a named snapshot. Set a name, description, transaction type, party role, required sections and fields. Show the purpose, reusable wording and a structural preview. The [starter library](#tpl-007) supplies initial choices. Each outline belongs to the project where it was created.

Inside an active project, owners and authorised editors can save a reusable outline with a name, optional purpose and ordered clause headings. Preview the saved outline before naming a new draft and selecting its governing law. A draft created from an outline starts with fresh clause IDs and the exact source template version recorded. Keep the outline scoped to that project and hide it when the project is archived.

An editor can provide reusable plain-text wording for individual numbered headings when creating or publishing an outline version. Show the wording under the applicable heading in the saved preview before contract creation. Keep duplicate headings distinct by position. Each line in the wording becomes an editable paragraph in a new draft. Empty entries leave their clause bodies empty, including for previously saved outlines. An outline started from a snapshot pre-fills only its headings and structure. The editor supplies reusable text deliberately and can use existing drafting markers such as `[[Price]]` for customer-specific values.

When the outline changes, preserve wording for unchanged numbered headings. Wording attached to a changed or removed heading stays out of publication and remains in the open form if the editor restores its number and title. Allow up to 2,000 characters for each clause and 20,000 across the outline. Reject invalid or misaligned input. Keep wording subject to the existing permission, withdrawal, version and retry rules. Creating or publishing a version leaves existing contracts unchanged.

Allow an editor to select which drafting brief fields to collect for a project outline. Store the field choices with the template version and show their labels in its preview before draft creation. Keep the values of those fields in the private drafting brief of each contract. Starting an outline from a snapshot offers the same choices with no values filled in. Existing outlines start with no suggested fields. A new draft can start before these details are supplied.

For each project outline version, an editor can enter an optional reusable transaction type and role for their own party. Show these choices in the outline preview and copy them into the drafting brief when a new contract starts from that exact version. Use the existing visibility rules for each brief field. Editors can change or clear them in the draft. Publishing another outline version leaves earlier drafts and versions unchanged. For outlines saved from a snapshot, start both inputs blank so that private deal context is only carried forward when entered deliberately. Earlier outlines, standalone drafts and independent copies start with neither value. Keep the descriptive defaults out of clause bodies and client copies.

Authors can mark individual headings in a project outline version as required. Show the numbered choices in the library preview. Duplicate headings can be selected independently by their outline positions. Changing the outline keeps selections for unchanged numbered headings and clears selections whose number or wording changed. A new draft records the original title, number and fresh clause anchor for each required heading from its exact template version. Subsequent template versions, renaming or moving clauses do not change that selection. Earlier templates and new copies without that source start with no required-outline entries.

From a named snapshot, start an outline using its saved clause headings and subclause structure. Show the source revision and allow the editor to change the headings and nesting before saving. For a snapshot with more than 40 clauses, let the editor select up to 40 while keeping their original order. If a parent is omitted, place the selected heading beneath its nearest selected ancestor, or make it a top-level heading if no ancestor was selected.

Each outline version records the clause hierarchy. Authors enter two leading spaces per level in the outline form. Require the first heading to be top-level and a child to follow an eligible ancestor. Explain invalid indentation and retain the entered outline for correction. The library preview shows the same numbered hierarchy as a new draft created from that version. Existing flat outline versions still produce top-level clauses. Creating a draft from a nested outline issues fresh identifiers for all headings and keeps their parent relationships. Only wording entered in the selected template version is carried into the new clauses.

An organisation owner can withdraw or restore a specific project template version in an active project. Record the actor and time for each change. Remove a withdrawn version from creation, recent shortcuts and [workspace search](connections.md#lnk-009). Its old creation link and an unsubmitted form cannot start a new draft. Preserve existing contracts, their source version and an exact retry of a draft already created from that version. Owners can see and restore withdrawn versions in the project template library. A competing decision requires reopening the template.

In an active project, owners and authorised editors can open the latest version of an outline while it is available, review its name, purpose, ordered headings and drafting brief fields, and publish their changes as the next version of the same outline. Use the latest recorded version as the starting point. If that version is withdrawn, an owner must restore it before anyone can publish another. Keep previous versions available until withdrawn and link each library entry to its exact version. Opening an outline without a version selects its newest available version. Preserve every existing contract’s source version and leave its clauses and brief unchanged. A competing publication or a change to the starting version’s availability requires reopening it. Replaying a successful publication with the same request, author, base and content returns the same version. Deny publication outside the active project or after edit access is withdrawn.

**Acceptance.** Replace client details and prices with fields and preview before publication. Exclude profiles, attachments, discussions and history. Preview reusable paragraphs and open a contract from that version. Verify separate clauses with the same heading receive the intended wording, and that drafting markers remain open. Verify a new contract contains no previous client data. Template updates leave existing documents unchanged.

**Evidence.** [Project outlines, saved snapshot headings and publication versions](../../tests/requirements/TPL-001/project-outlines.test.mjs), [withdrawn versions, stale forms and preserved source revisions](../../tests/requirements/TPL-001/template-availability.test.mjs), [pinned required headings](../../tests/requirements/REV-002/required-outline.test.mjs), and [versioned drafting defaults](../../tests/requirements/TPL-001/drafting-defaults.test.mjs).

<a id="tpl-002"></a>
### TPL-002 · M0 · verified · Separate presentation from content

Owners configure multiple letterheads with logos, page size, margins, fonts, heading, list and footnote styles, headers and footers. Editors compare [previews](drafting.md#doc-009) and select a letterhead. Pin its version in snapshots.

In an editable contract, choose Plain or a saved letterhead version from the same organisation. Preview the selected layout with the current saved contract before applying it. Changing the layout saves an attributed revision with the selected version and its settings. Keep clause content, identifiers, parties and governing law unchanged. Use the pinned settings in saved preview and Word export. Later letterhead versions leave earlier revisions unchanged. Restoring or duplicating a snapshot retains its layout. If a newer draft revision exists, let its author review it before applying the layout.

In the contract settings preview, show the currently saved layout alongside the proposed layout when they differ. Render both from the same labelled saved revision. Identify each layout and its version or Plain, keep both visible on wide screens, and stack them where space is limited. When the saved layout is selected, show its preview alone. Changing or closing the comparison does not save a revision. Open each preview through the existing authorised client rendering route. Applying the proposed layout remains an explicit action.

**Acceptance.** Preview the saved layout and a branded alternative from the same revision, then compare an older pinned brand version with Plain. Switch between plain and branded layouts without changing text, parties, clause IDs or link targets. Preserve old snapshots. Exclude other organisations’ letterheads.

**Evidence.** [Comparing named layouts, pinned exports, restore and revocation](../../tests/requirements/TPL-002/pinned-letterhead.test.mjs) and [list and footnote styles](../../tests/requirements/TPL-008/list-and-footnote-styles.test.mjs).

<a id="tpl-003"></a>
### TPL-003 · M1 · draft · Import a Word template

During [DOCX import](drafting.md#doc-007), let editors retain structure, supported styles or both. Compare against the original and list substitutions and unsupported features before confirmation. Publish separately.

**Acceptance.** Test a header, multilevel numbering and a missing font. Show substitution before saving. Style-only imports exclude source text. Cancellation leaves the catalogue unchanged.

<a id="tpl-004"></a>
### TPL-004 · M0 · verified · Insert contract variables

Insert named text variables filled by hand or from company, client, transaction and snapshot details. Show each value's source when it is chosen and list every use. Preview the affected clauses, then update the draft in one undoable step. A newer profile leaves a variable unchanged until an editor confirms the new value.

Editors can insert a named, manually entered text variable at the caret and choose it again elsewhere in the same draft. Require a value and keep the field identity with each use. Save its value with the revision and render the value as ordinary text in print and Word. Keep reusable field names in the editor.

For an existing text variable, show its current value and the clauses containing it. Apply a confirmed new value to all occurrences in one undoable edit. Preserve separately typed wording and old revisions. If a colleague adds an occurrence in another clause while the value changes, reconcile it to the updated value. If two people change the same value differently, require a single explicit choice for all uses.

When editing an existing variable, let the editor explicitly load a replacement from the saved value pickers available to that session. Apply the same access, selected profile version, and source field rules used for a new variable. Show the current value, proposed value, most recently selected source and affected clauses before confirmation. Selecting or editing a candidate leaves the draft unchanged until the editor confirms Update all uses. Cancelling leaves the saved value in place. Changing the selected variable clears the candidate and any outstanding lookup in the form. Keep the list of affected clauses from the draft version opened with the form. If a colleague changes or removes one of those clauses, require the editor to reopen the form before applying the replacement.

When creating a text variable, an editor can ask to load the current display labels of named snapshots from the same editable contract. List the revision alongside each label. Choosing a label fills the text value for review before insertion. State that the value will appear in the client copy. After insertion the value is stored with the draft like a manually entered value. Later changes to the display label leave the inserted value and previous copies unchanged. Require an active project, current edit access and the organisation’s session policy when loading labels. If no eligible label is available or the list cannot load, keep manual entry available.

While creating a text variable, an organisation owner with current access to edit the draft can load the legal and trading names from the [company profile version](workspace.md#org-007) selected for the contract, or the latest saved profile when the selection is open. Show the field and source version before filling the value for review. Insert the chosen wording only when the owner confirms the variable. Preserve the value if the company profile changes. Require an active project and the organisation’s session policy. Keep manual entry available when there is no suitable name.

In the same company profile picker, offer the recorded country of registration, company registration number and VAT registration number. Label the field and source version using the workspace language. Leave empty fields out of the results. Expand the lookup only when requested and keep names-only requests available. A registration-only lookup returns these registration fields and company names. Selecting a value fills the variable form for review and inserts it only after confirmation. Stored values remain fixed when an owner updates or clears the profile fields.

The owner’s company details picker can also load the registered address from the same selected or latest saved profile. Show the source version and put the complete address on one line for review before insertion. Join its whitespace with spaces and retain the complete wording up to the profile’s 800-character limit. Include the address only in the explicit company details lookup. Apply the same active-project, owner and session checks. The saved variable and client copies use the address the owner confirms, even when the profile later changes. Keep manual entry available.

In the text variable form, an organisation owner can explicitly load standard payment terms from the same selected company profile version, or the latest saved profile when the selection is open. Require an active project, current edit access and the organisation's session policy. Return only the payment terms for this lookup. Keep them out of company name, registration and address results. Join whitespace with spaces, show the source version and fill the editable value on selection. Insert the reviewed text only after confirmation and include it in client copies as ordinary wording. Profile changes and clearing the source terms leave inserted values and earlier client copies unchanged. Keep manual entry available when the terms are empty or the lookup is unavailable.

An editor creating a text variable can also load the party names from the latest saved drafting brief for that contract. Show whether each name is our party or the other party and show the source revision. Choosing a name fills the value for review before insertion. Keep the variable fixed when the brief changes and leave manual entry available when no names can be loaded. Require edit access to the active project and the organisation’s session policy. Exclude all other brief fields from the response.

An editor can also load the current names of [clients linked to the active project](workspace.md#org-009) when inserting or replacing a text variable. Show the client name and its directory version. Offer only names linked to that contract’s project, even when the editor can see other projects. Require current project edit access and the organisation’s session policy. Confirm the value through the same review form as other variables. Renaming or unlinking a client leaves the confirmed value and earlier revisions intact. Keep manual entry available when the list is empty or unavailable.

An editor creating a text variable can load the payment amounts or basis, currency and key commercial dates or triggers from the latest saved drafting brief for that contract. Show each recorded value with its field label and source revision. Leave open and inapplicable fields out of the list. Return only these three fields, with the same project access and session checks as for party names. Selecting a value fills the variable form for review. Insert it only after confirmation and keep it fixed when the brief changes. If the lookup fails or has no eligible values, keep manual entry available.

**Acceptance.** A price change updates linked occurrences, preserves manually entered figures and leaves snapshots untouched. Flag a value still written as a drafting marker, such as `[[Price]]`, through the [integrity findings](review.md#rev-002). Insert a selected snapshot label and check that Word and print show its value. Rename the snapshot and verify that the inserted value stays fixed. Reject label lookups by readers and outside the contract’s scope. Select a company registration number from a pinned profile and verify the same value in the saved contract and client copies after the profile changes. From that profile, insert a multi-line registered address longer than 300 characters and find the complete reviewed value in the working draft, Word and print. Deny the company details lookup to a project editor without organisation ownership. Load multi-line payment terms from a pinned profile and insert their reviewed one-line wording. Verify that only the explicit lookup returns such terms and that the saved Word and print copies retain the value after the profile clears it. Deny the terms lookup to a project editor without organisation ownership. In a draft containing two uses of the same name, preview its replacement from a newer profile. Confirm the change and reload the draft to see both uses update in one revision. The previously saved client copy retains the original name. Remove an affected clause in a competing revision while the replacement form is open and reject the attempted update from the stale form.

Insert a linked client’s name, rename the client and confirm the new name for the working variable. Verify that an earlier snapshot still shows the original value. Unlink the client and confirm that the lookup no longer returns it. A reader and an editor from another project cannot use the lookup for that contract.

**Evidence.** [Company details, payment terms, deliberate updates and fixed client copies](../../tests/requirements/TPL-004/company-names.test.mjs), [manual values, snapshot labels and concurrent changes](../../tests/requirements/TPL-004/text-variables.test.mjs), [one-revision updates and refused stale forms](../../tests/requirements/TPL-004/shared-value-updates.test.mjs), [party names and transaction terms from the saved drafting brief](../../tests/requirements/TPL-004/party-names.test.mjs), [linked project client names and fixed variable values](../../tests/requirements/TPL-004/project-client-names.test.mjs) and [drafting markers flagged on saved revisions](../../tests/requirements/REV-002/drafting-fields.test.mjs).

<a id="tpl-005"></a>
### TPL-005 · M1 · draft · Calculate amounts and validate instalments

Offer optional formulae using permitted operations on typed values. Account for currency, rounding and remainders. Show calculations and explain discrepancies. Detect cycles and incompatible units.

**Acceptance.** For £20,000 split 30/40/30, show £6,000, £8,000 and £6,000, with a 150% cap of £30,000. Warn on 95% totals. Division by zero invalidates the displayed result.

<a id="tpl-006"></a>
### TPL-006 · M1 · draft · Adapt sections to answers

Authors link sections and prompts to fields and interview answers. Suggest a schedule for data processing, terms for subcontracting, renewal terms for subscriptions and a transfer date question for IP rights. Leave unknowns open. Explain the trigger and preview changes to existing text.

**Acceptance.** Repeating answers cannot duplicate sections. When a condition ceases to apply after manual editing, offer retention or removal, show affected links and preserve history.

<a id="tpl-007"></a>
### TPL-007 · M0 · verified · Browse the bundled starter library

Ship versioned starter templates for the following documents. Each entry identifies purpose, intended parties, applicable jurisdiction, revision, review status, assumptions, required inputs and interview questions. Use [template creation](#tpl-001) for custom versions. Make unanswered questions usable without a model and connect them to the [AI interview](assistant.md#ast-002) when available. Clearly identify unreviewed content.

The project library previews the initial England and Wales starter entries. Each preview presents the clause outline, required inputs and interview questions for that version. The first entries contain structural prompts and carry an unreviewed status. An editor can confirm a title and open a working draft with an empty body under each starter heading. Record the starter ID and version with the draft. Assign fresh clause IDs on each creation and keep unanswered inputs available in the library.

- Non-Disclosure Agreement (NDA)
- Master Services Agreement (MSA)
- Statement of Work (SOW)
- Software Development Agreement
- Consultancy Agreement
- Maintenance and Support Agreement
- Data Processing Agreement
- Intellectual Property Assignment
- SaaS Agreement
- Licence Agreement
- Contract Amendment
- Termination Agreement

**Acceptance.** A fresh installation lists all twelve starters. Preview questions and jurisdiction before creating a draft. Flag mismatches with the selected law. Editing a local copy or updating the library cannot alter an existing contract or imply legal approval.

**Evidence.** [Starter catalogue and Chromium acceptance tests](../../tests/requirements/TPL-007/starters.test.mjs).

<a id="tpl-008"></a>
### TPL-008 · M0 · verified · Design document branding visually

Extend [versioned letterheads](#tpl-002) with a visual designer that shows its controls beside a live sample. Set the paper, margins, typeface, heading colour and text sizes. Add a first-page heading line, a header from the second page onwards, a footer, a logo, a Draft or Confidential watermark, a cover page and a generated contents list. Clause numbers follow the clause hierarchy, and every page shows its number and the page total, such as 1 / 12. Allow preview, undo, reset and saving as a new version. Editors insert [signature blocks](interface.md#ux-012) into a contract, and the layout prints them.

The organisation owner can create and version named letterheads. The first designer controls paper size, uniform margins, typeface, heading colour and a first-page heading line. Preview changes on a synthetic sample using the client print renderer. Reset the form to its saved settings. Saving changed settings appends an attributed version. Reopen earlier versions for viewing. If a colleague saves a newer version while the form is open, keep the unsaved choices and ask the owner to reopen the latest version before saving again. Keep the Draft label visible in the sample. The owner can place the contract title, parties, Draft label and first-page heading on a separate cover. The live sample shows the cover before the body, while the print view and Word put the first clause on the following page. Applying a later letterhead version leaves previously saved layouts intact.

Undo the last unsaved field edit in the letterhead designer and update the live sample with the restored values. Treat successive changes in one focused field as one edit. Reset returns to the saved settings and clears the undo history. Undo and Reset leave the saved letterhead version unchanged.

The letterhead designer accepts an optional one-line footer. Show it below the live sample. In Chromium print output put it in the bottom margin of each page, with the page count separate. In editable Word include it in the repeating footer and retain the page counter. Keep earlier pinned letterhead versions when the line changes or is cleared. Plain and older letterheads have an empty footer.

Allow an optional one-line running header in the letterhead designer. Preview its wording and use the pinned typeface and heading colour. In browser PDF and Word display it in the top margin from the second page onwards. Preserve the first page’s title block, selected watermark, repeated footer and page count. Include the field in Undo, Reset and letterhead version history. Earlier and plain layouts start with an empty running header.

In the live designer and workspace print previews, flag a running header or footer whose measured text exceeds its single-line print area. Use the selected typeface, paper and margins, with separate room for the page count. Refresh the warning as those inputs change, including after Undo and Reset. When comparing layouts, check each preview against its own settings. For a saved revision, use its pinned layout. Keep the warning with the workspace controls, and allow printing or saving after the author reviews it. Name the Word typeface in the saved preview so that an editor can check for font substitution before downloading.

Offer None, Draft and Confidential as watermark choices. Preview the selected label centred over the sample page and use the same centred position on every page of the saved layout in browser print and Word. Keep it legible without obscuring clause wording. Store the choice with each letterhead version and retain that choice in every revision that pins the version. Older letterheads default to None. Keep the existing Draft label on the first page.

An organisation owner can upload a static PNG logo of up to 256 KiB and 1,024 pixels on each side when creating a letterhead version. Preview the selected logo with its original proportions. Keep it when editing another field, or replace or remove it in a new version. Validate the file content and store the normalised image as an immutable asset scoped to the organisation. An invalid upload leaves the previous valid preview, undo history and saved version available for another attempt. Resolve the asset from the exact selected or pinned letterhead version in the layout sample, print and Word export. Access follows the permissions for the project and revision. Keep binary logo data out of working draft saves and live revision events.

Set the first-page logo alignment to Automatic, Left, Centre or Right. Apply the selection to the logo independently of the title block in the live sample, client preview, PDF and editable Word copy. Automatic centres the logo on a separate cover and aligns it left above an inline title block. Include alignment in Undo, Reset and letterhead version history. Changing it keeps the original logo asset and leaves older pinned revisions unchanged. Earlier letterheads use Automatic.

Offer an optional Contents list in the visual designer and show it in the live sample. In client preview, browser PDF and Word, place it after the title block or the separate cover. Generate the list from the exported revision’s clause headings in their saved order. Each entry links to the same stable clause target used by internal references. Keep the list out of the editable contract text and omit it for layouts saved without the option. Later heading, order and layout changes leave existing snapshots unchanged.

Set body text size from 10 to 14 points in half-point steps. Show the selected size in the letterhead sample and use it in the saved preview, printed PDF and editable Word copy. Pin the size with the layout version and include it in Undo and Reset. Earlier and plain layouts use 11.5 points when they have no saved value.

Set clause-list indentation to 12, 18 or 24 points per list level. Apply it to ordinary bulleted and numbered lists without changing their markers or their numbering. Keep the generated contents and the footnote list independent of this setting. Set footnote text size to the format default or a size from 8 to 12 points in half-point steps. Show both controls in the live sample and apply the pinned settings in the client preview, printed PDF and editable Word. Include both controls in Undo and Reset. Earlier layouts retain 18-point list indentation and their original footnote sizes.

**Acceptance.** Create a branded multi-page layout. Insert a section and check numbering, cross-references, contents and total pages after repagination. Verify the cover, logos, watermark choices and signature blocks in preview, DOCX and PDF. Flag clipping and font substitutions before export. A draft remains visibly identified under [DOC-006](drafting.md#doc-006).

**Evidence.** [Owner-only letterhead design and versioning](../../tests/requirements/TPL-008/letterhead.test.mjs), [watermarks in saved previews and client copies](../../tests/requirements/TPL-008/watermark.test.mjs), [versioned logos with project and revision access](../../tests/requirements/TPL-008/logo.test.mjs), [linked contents in saved client copies](../../tests/requirements/TPL-008/contents.test.mjs), [pinned list and footnote styles in preview, PDF and Word](../../tests/requirements/TPL-008/list-and-footnote-styles.test.mjs), [live and saved margin warnings](../../tests/requirements/TPL-008/margin-warnings.test.mjs), [a branded multi-page contract before and after a new section](../../tests/requirements/TPL-008/branded-document.test.mjs), and [the Word typeface named before export](../../tests/requirements/DOC-009/print.test.mjs).
