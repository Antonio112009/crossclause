[Home](../../README.md) / [Requirements](README.md)

# Organisations and access

An organisation owns its data. Projects group contracts by transaction or business area. A counterparty record grants no access. Combining data across organisations requires [sharing permission](#org-006).

<a id="org-001"></a>
### ORG-001 · M0 · verified · Create and switch organisations

Users sign in with personal accounts and own the organisations they create. List only organisations backed by an active membership for the authenticated actor. Require sign-in before opening the private workspace and follow the [organisation’s two-factor policy](operations.md#ops-002). Keep the organisation, project and our party’s role visible in the editor header.

An authenticated account can create an additional organisation from the directory. Create the organisation and its first owner membership together. Start with isolation enabled. Show the new organisation alongside existing memberships and offer to open it immediately.

From a stored contract, open a switcher that loads current organisation memberships. Open the selected organisation’s landing page and clear the active search, comparison selection and project filters. Only the destination’s history and open contracts are available there. Keep each account’s saved tabs separate by organisation as specified in [UX-003](interface.md#ux-003). If the editor has unsaved wording, ask them to save and switch or return to editing. Wait for a confirmed save before navigating. If the save fails or conflicts, keep the current document open and allow recovery. Check access again when opening the destination.

**Acceptance.** Create identically named projects in two companies. On switching, offer to save edits in the original company first, then open the destination without the original workspace’s search, history or selected documents.

**Evidence.** [Create and switch between isolated companies with identically named projects](../../tests/requirements/ORG-001/organisation-directory.test.mjs) and [save-confirmed switching from the editor](../../tests/requirements/ORG-001/organisation-switch.test.mjs). See also [trial enrolment and organisation access](../../tests/requirements/OPS-002/organisation-two-factor.test.mjs).

<a id="org-002"></a>
### ORG-002 · M0 · verified · Manage membership and permissions

Owners manage membership, settings, project grants and ownership transfers. Editors create, edit, run checks and export. Reviewers read, comment and resolve findings. Readers can only view and search. Internal discussions are visible to owners and the project’s editors and reviewers. Non-owners need explicit project grants. Invitations are single-use, time-limited and recipient-specific.

Owners can open an organisation-level members directory with each active member’s display name, organisation role and joining date. Membership in this list confers no project access. Recheck ownership before returning the directory and exclude revoked memberships and members of other organisations.

An owner can create, copy and revoke a 24-hour invitation for an email address, one project and an editor, reviewer or reader role. The link carries a secret and is shared by the owner. Its secret is stored as a digest and stays out of request URLs. Existing accounts must accept while signed in with the nominated email. An account which has enabled two-factor authentication must first confirm it in that session. A recipient without an account can set up credentials through the invitation. Opening the organisation afterwards follows its [two-factor policy](operations.md#ops-002). Accept the invitation, membership and explicit project grant together. An invitation can add a project to an active membership with the same role. Restoring a revoked membership and changing an existing role require owner action outside the invitation flow.

Owners can review active explicit project grants and revoke a colleague's access to one project. Cancel that recipient's outstanding invitations to the same project in the same operation. Keep other project grants active and enforce the revocation on the next request, including requests made with an existing session or document link. A retry applies to the grant the owner originally selected. A replacement grant issued later remains valid.

An owner can remove an active editor, reviewer or reader from the organisation through the members directory. Name the affected account in the confirmation. The removal ends access to every project in that organisation from the next request, including requests using an existing session, old link or pending invitation. Preserve access granted by other organisations and retain authorship and previous decisions. The action never removes an owner. Check the displayed membership before applying the removal and treat an exact retry as the original decision.

An owner can restore the non-owner membership shown in a removal event. Restore the same account and organisation role as a new membership period. Close its previous project grants and pending invitations in that organisation before reactivating the membership. An old invitation cannot grant access after restoration. A fresh project invitation with the restored role can grant access through the normal acceptance flow. Existing grants in other organisations and documents' recorded authorship stay intact. Bind restoration to the displayed removal event. An exact retry returns the original outcome, and a stale event cannot restore a later removal.

An owner can change an active non-owner member between editor, reviewer and reader in the members directory. Show the affected account and the current and selected roles before confirmation. Apply the new role on the next authorised request while preserving all current project grants and the member’s recorded authorship. Close outstanding invitations for that account in the organisation when the role changes. Require a fresh invitation for additional project access. Recheck the membership period and the last role change when saving. An exact retry retains the original event, a stale form asks the owner to reopen the directory, and choosing the current role leaves the membership unchanged. The owner can read attributed role changes in the directory under the same access rules as the existing membership history.

From the members directory, an owner can offer their ownership role to an active non-owner in the same organisation. Show both accounts, the recipient’s current role and the former owner’s resulting reader role before confirmation. Explain that the recipient gains access to every project and that the former owner can only read projects for which they hold an explicit grant. Both accounts must confirm in their own sessions with a verified second factor, including in trial organisations. Keep a single active offer for the organisation for up to 24 hours. The owner who made it can withdraw it. The named recipient can open it from the organisation workspace and accept or decline it. Declining, withdrawal and expiry leave access as it was.

On acceptance, recheck both membership periods, the recipient’s recorded role and the offering account’s ownership. A role change, removal or restoration makes the old offer unusable. Promote the accepting member and change the offering member to reader in the same transaction. Preserve explicit project grants and previous authorship. Close outstanding project invitations issued by the former owner or addressed to either account as part of the transfer. Recheck permissions on the next request, including requests using an existing session or link. Access to [stored bank details](#org-007) follows the new owner role, the current verified session and any separately granted viewing rights. Offers confer no access before acceptance. A retry of the same decision retains one outcome. Someone from another organisation or an unconfirmed account cannot read another member’s offer or change either role. Record the outcome under [OPS-003](operations.md#ops-003).

**Acceptance.** Prevent removal of the last owner. Reject revoked invitations and direct write requests from readers. Membership alone never opens existing projects. Change an editor to a reader and keep the granted project available for reading. Reject further edits, a pending old invitation, stale role changes and an attempt to change an owner through the same form. Offer a transfer to an editor, confirm it from that editor’s account and observe one atomic role change and one attributed record. The previous owner cannot open former owner-only pages or ungranted projects, and the new owner can open them. In the same sessions, the new owner can open the bank details and their saved versions, while the former owner without a viewing grant loses access. Reject an expired, withdrawn or stale offer and leave access unchanged.

**Evidence.** [Role permissions, invitations, the membership directory, role changes and verified ownership transfers](../../tests/requirements/ORG-002/members.test.mjs).

<a id="org-003"></a>
### ORG-003 · M0 · verified · Organise project material

Owners create, rename, archive and restore projects. Editors [organise and tag documents](#org-011), filter by status, party and type, and link agreements to specific schedule revisions. Archives are read-only.

Create a named project from the active organisation and show it in that organisation's workspace. The server requires an active owner membership for creation. Owners see their organisation's projects. Other members see only projects for which they hold an explicit active grant. Use a request identifier so retrying the same creation does not create duplicates.

An owner can rename a project in its settings. Keep the existing project ID, grants and contract links. If another save changed the settings since they were opened, ask the owner to refresh before overwriting a different name.

Owners can archive a project from its settings and restore it from the organisation's archived projects list. Check the displayed settings version when changing archive state. Archived projects appear under that list and outside ordinary search and recent activity. Existing authorised links open the project's contracts and discussions for reading. An open editor switches to read-only when it receives the updated permission and keeps any local text. Saved snapshots remain available to people with export access. Restoring a project makes its existing drafting and organisation controls available again.

On the project contract list, owners, editors and reviewers can filter by the current saved revision’s internal review status. A revision is Draft before submission, In review after submission, and Approved or Returned after the recorded decision. A newer revision starts as Draft while previous decisions remain in version history. The status filter combines with tags and favourites and applies to archived projects for authorised readers of the review history. Accounts with the reader role receive the normal contract list even when opening a URL with a review status filter. The list omits review labels for those accounts.

Filter the project list by contract type and recorded party alongside status, tags and favourites. Classify contracts by their recorded starter, project template origin or unclassified draft. An available transaction type in the current drafting brief takes precedence for people permitted to edit it. These people can also select either party recorded in that brief, matched case-insensitively. Apply the same access check to filter choices and results. Keep party names and private transaction types out of filter URLs. A working revision change updates its choices without altering any saved revision. Ignore unknown or unauthorised filter values. In an archived project, show the filters available from its authorised read-only metadata.

From an agreement’s named snapshot, editors can link a named snapshot of another contract in the same project as a schedule. Show both revision numbers and open the exact linked revision. A newer working draft leaves the link fixed. Keep this register internal to the project. Adding and removing a link records its actor and time. A repeated link leaves one active association. A retry of a removal cannot remove a later association. Readers can follow existing links within their project grant. Archived projects keep their links available for reading and prevent changes until restored.

**Acceptance.** Exclude archives from ordinary results. Restore IDs and links unchanged. Reject links to another organisation’s schedules.

**Evidence.** [Archived project permissions and recovery](../../tests/requirements/ORG-003/archive.test.mjs), [version-pinned schedules](../../tests/requirements/ORG-003/schedules.test.mjs) and [current-revision review filters](../../tests/requirements/ORG-003/review-filter.test.mjs) and [contract types, recorded parties and project settings](../../tests/requirements/ORG-003/type-party-filter.test.mjs).

<a id="org-004"></a>
### ORG-004 · M0 · verified · Enforce access boundaries

Check actor, organisation, project, operation and resource server-side on every read and write, including files, indices, graph, cache, events and background results. Establish a fresh transaction context for protected database rows using the authenticated actor and selected organisation. Deny organisation rows when either context value is absent. Revocation applies from the next request. Derived content requires access to every restricted input.

Refresh export permission through the working draft’s authorised event stream. If the grant or session ends, close the client preview, release page thumbnails and remove the export controls. Keep the draft readable for a colleague who still has read access. Restore the controls when permission returns. Archiving a project still allows export for someone who retains the grant.

Before offering a locally prepared Word file for download from a stored draft or fixed revision, check the selected saved revision through a private, uncached HEAD request to its preview. Require the account that opened the editor and current export permission. If the account has changed, the server redirects to sign-in or the check fails, withhold the download.

After moving between workspace pages within the application, Back and Forward load the earlier page from the server again, so the copy kept by the application never replaces the access check. Moving between places on one page does not reload it. Ask before leaving unsaved text this way. If the person stays, keep the text and the address of the open page.

**Acceptance.** An unauthorised ID looks absent. Revocation hides names, excerpts, counts and previously generated reports even via old links and the Back button.

**Evidence.** [Database role context, two-company boundaries and revocation](../../tests/requirements/ORG-004/postgres-access.test.mjs). [Returning with Back and Forward to organisation, project and contract pages after access is revoked](../../tests/requirements/ORG-004/history.test.mjs) in Chromium. [Every workspace address, table, stored record and privileged database function as an outsider, a revoked colleague and a removed member, with logo files and links from a contract that stays open](../../tests/requirements/ORG-004/boundaries.test.mjs). [Background checks requested before access was revoked](../../tests/requirements/REV-001/queue.test.mjs). [An open draft closes after access is revoked](../../tests/requirements/COL-002/presence.test.mjs). [Changes to export access in an open draft and a fixed revision](../../tests/requirements/ORG-004/export-access.test.mjs).

<a id="org-005"></a>
### ORG-005 · M1 · draft · Describe the parties

Editors record legal entities, roles, business facts, goals, constraints and the source of each fact. Select one or more parties and profile versions per transaction. Leave unknowns blank.

**Optional first visit.** Offer a short business interview when setting up an organisation. Allow the user to skip it, start drafting and return later from company settings. Ask for the business name and what it does. Accept free text or [editable dictation](interface.md#ux-018). Omit employee questions and invitations. Keep manual entry available without AI or internet access.

Show the intended organisation and audience before saving. Present proposed profile fields and individual [memory suggestions](assistant.md#ast-003) separately for correction, selection or rejection. Use the normal [organisation creation](#org-001) or [profile update](#org-007) permissions. Never publish the raw account of the business to colleagues by default. Do not overwrite existing details silently.

**Research the company.** Let the author enter a public company website and explicitly request a lookup. Offer a separate option to look further afield using approved public sources such as [Companies House](integrations.md#api-010). Show the destinations, public identifiers or search terms and any [model cost](models.md#mdl-003) before dispatch. Keep the interview, recording and private facts out of external searches. Apply [source restrictions](operations.md#ops-009) to every page and redirect. Treat statements on the website as claims from that business. Ask the author to resolve uncertain company matches.

Show a short, plain-language summary and proposed fields such as activities, services and markets. Give each field an editable value, source link, retrieval date and **Add** action. Clearly distinguish new information, matches, conflicts and unknowns. Show the existing value beside a proposed replacement. Let the author review selected changes together before saving, then list the fields actually added or changed. Report unavailable sources and incomplete results without inventing missing details.

**Acceptance for research.** A website describes two services and disagrees with the existing business address. Add one service, edit its description and leave the address untouched. The saved profile contains just the approved change with its source. Declining broader research sends no search query. A failure on a second page preserves the manual answers and labels the coverage gap.

**Acceptance for setup.** Skip the interview and open a draft. Return later, dictate a description, correct the proposed name and accept one fact. A failed lookup preserves the draft answers. Saving twice after a retry creates no duplicate organisation or fact. No employees are added and no rule or automatic check is activated.

**Test facts.** In a [contract test](review.md#rev-016), record one to eight short statements. Identify our company or the other party, mark each as confirmed, unknown or hypothetical, and optionally record a private source. If our company is the client, identify the other party as the supplier throughout the form, model request and findings. Keep the statements within that editor’s test on this contract unless explicitly added to memory. The editor supplies the classification. A lack of evidence must never establish a negative fact. Keep sources out of model requests and keep assumptions distinct from confirmations. A saved test records the editor, time and version of the set.

**Company & Client Memory.** An editor can save a fact directly or explicitly remember a statement from a test. Store up to 100 private facts per editor and profile. The company profile follows the organisation. A client profile follows its directory identifier only in editable projects linked to that client. Show the profile and statement, classification, optional private source, revision and date. Require current editing access to the agreement for every operation. Support correction and removal with version checks. Reject stale updates and cross-profile moves. A namesake, an independently copied client or another organisation never inherits facts. Organisation-level profile entries are separately authored and survive deletion of an individual project.

Select specific facts for a test. Allow the company and at most one directory counterparty in a two-party test, including across separate selections. Copy the exact selected statement, classification and source into its private definition with the fact identifier and revision. Editing a copy explicitly detaches it. Display a newer version for acceptance without silently rewriting the test. A new, corrected or removed memory entry cannot rewrite a prior test or its history. Forgetting removes the reusable fact. Explain the separate test snapshots before deletion. A missing or outdated link prevents use in a fresh assessment until replaced or explicitly detached. Recheck the link against the authorised profile on each use.

Use [Smart Memory Extraction](assistant.md#ast-003) to propose individual statements from a description in chat. A project note must never silently become a general fact about either party.

**Memory Intelligence Dashboard.** From the organisation menu or document chat, an owner or editor can browse their private company and client memory across currently editable agreements in this organisation. Deduplicate by fact and directory identity, never by name. Require an editable agreement for the company and an editable project with an agreement linked to the exact client for each client profile. Search statements and private sources and filter by profile. Show the classification, version, last change, linked tests and agreements, [possible conflicts](assistant.md#ast-003) and [rechecks](review.md#rev-016). Allow a correction with the existing version and access checks. Never aggregate colleagues' entries or expose a profile through a stale test link. Check current access on return, before changes and on every server action.

**Fact history.** Preserve the previous statement, classification, source, version and change time on each successful correction including changes made from the editor and chat. Show all available versions in order, indicating where earlier data predates capture. Do not reconstruct missing versions from test copies. Apply the current fact's visibility to every version. Forgetting the fact also removes its private change history and links to possible conflicts. Independently saved test snapshots and run history follow their own retention rules.

Open [Memory Impact Analysis](review.md#rev-016) from a fact or after correcting it. Keep earlier versions and the source notes visible only to their author. Return to the fact without losing the active search or profile.

**Acceptance for the dashboard.** One client linked to two projects appears once. If two accessible clients have the same name, append enough of each directory identifier to distinguish them in the profile filter and on each fact, even when the first eight characters match. Filtering by either client shows only that client's facts. A revoked or archived last project hides its private profile. After an edit, compare the original with the current source. No failed update creates a history entry.

**Acceptance.** From “Our client supplies US customers. We have no insurance for this project”, let the editor save the first statement for the client and the second for this engagement alone. Missing proof of cover must leave cover unknown. Profile updates leave old reports intact. Offer to confirm the new version before rerunning. Analysis cannot reveal a restricted profile.

<a id="org-006"></a>
### ORG-006 · M0 · verified · Control organisation isolation

Owners toggle isolation, which is on by default. Both organisations must permit sharing, and only organisations the person owns take part. Enforce [project permissions](#org-004) separately. Isolation blocks [search across organisations](connections.md#lnk-008) and [copying client names](#org-009) in both directions. Its owner still sees its recent activity and work counts on [Home](interface.md#ux-005), in that organisation's own card. Later features that exchange material between organisations, such as a personal library, shared examples or AI context, must follow the same switch before they are released.

An owner can change isolation from the organisation workspace. Start new organisations in isolated mode. Save each change against the displayed settings version and record its author, time and previous and new state. Reject a stale change when another owner saved a different decision. Readers, reviewers and editors cannot change the policy. Local project access is independent of the switch.

Explain the effect of isolation beside its control. Link owners to a read-only history in organisation security. Show the previous and new state, setting version, acting account and UTC time for each saved change, newest first. Show the account’s current directory name when available and retain its account identifier in the event details. Give owners access to earlier entries without mixing organisations.

While a person keeps results of a [search across their organisations](connections.md#lnk-008) open, recheck the current session, ownership and isolation versions at each visible result check without rerunning the text search. If the starting organisation or session can no longer be verified, clear the combined results. If another organisation is unavailable or its isolation version changed, remove its result group, excerpts and links, and retain the other verified groups. Only an explicit new search can populate removed results again. When a window regains focus or a browser restores the page from history, hide the results while rechecking access to the existing result set. A check that fails to verify the result leaves it hidden. Local searches continue to follow their existing access rules.

**Acceptance.** Recheck permissions before returning results. On isolation, remove shared results. Local work continues. Explain that existing authorised independent copies cannot be recalled and the system clipboard is outside the application’s control. Two opposite decisions appear once each in the owner’s history. An exact retry adds no event. A member without the owner role cannot open the history.

**Evidence.** [Isolation settings and ownership](../../tests/requirements/ORG-006/isolation.test.mjs), [loss of access on an open shared search](../../tests/requirements/LNK-008/owned-search.test.mjs), [name copies refused by either organisation](../../tests/requirements/ORG-009/clients.test.mjs) and [separate Home cards for isolated organisations](../../tests/requirements/UX-005/activity.test.mjs).

<a id="org-007"></a>
### ORG-007 · M0 · verified · Maintain company details

Version legal and trading names, country of registration, registration number and mandatory registered address. Adapt tax identifiers and validation by country, including VAT where applicable. Support [branding](templates.md#tpl-002), optional payment terms and bank details. Grant separate rights to view bank details and include them in contracts. Select a legal entity and profile version per contract.

Organisation owners can save the legal and trading names, country of registration, registration number, tax identifier and registered address from the organisation workspace. Keep incomplete details as a draft. The profile becomes complete once it records a legal name, country of registration and registered address. Each save appends an attributed version. Owners can open past versions and stale forms cannot replace a newer version. The owner can record optional standard payment terms with the same versioned profile, view their historical values and clear them in a new version. Keep terms internal until an editor explicitly uses them in a contract. Profile completeness remains independent of payment terms.

An owner can record optional bank details as a payment-instructions text block from the company profile. Require a confirmed second factor to open or change it, including in trial organisations. Keep these records separate from ordinary company profile versions and completeness. Save against the displayed version and attribute each new version. Clearing the current value creates an empty version. Exact retries keep the original version, and a competing save requires reopening it. Owners can open earlier versions. Keep the stored records outside ordinary company lookups, search, templates and drafting context. Reuse requires the separate confirmation below.

An owner can allow an active colleague to view the current bank details. Show the affected account and the current setting before changing it. Keep the grant tied to that membership period, and recheck the grant and current session on each request. Require a confirmed second factor for viewing and changing grants. Removal, restoration and subsequent revocation do not restore an old grant. A stale change requires reopening the permissions, and a repeat of the same original decision keeps one record. Owners can see the grant decisions with their actor and time. A viewing grant does not provide an insertion control or a contract grant. Insertion into a contract requires its own permission and explicit approval of the wording.

An owner can grant or revoke permission to insert bank details separately from permission to view them. A delegated editor needs both grants and current edit access to the target project. The insertion grant follows the same membership period, stale decision and history rules as the viewing grant. It grants no access to a project, and the viewing grant alone does not authorise insertion. Owners can insert their own organisation’s details in an active project with confirmed second factor.

From an active draft’s settings, preview the current bank details, their version, the saved contract revision and the available numbered clauses. Require the editor to select a clause and confirm that the payment instructions will become ordinary contract text and will be included in client copies. Open the preview in a separate tab so the original editor stays open. Append the displayed instructions as plain paragraphs to the selected clause in one attributed saved revision. Record the source bank details version and the clause on that revision. Recheck the session, both permissions where delegated, project access, current bank details version and the expected draft revision before saving. A change to either version requires reopening the preview. An exact retry returns the saved revision without inserting the wording again. A withdrawn grant, archived project, empty payment instructions or missing clause leaves the draft unchanged. Updating or clearing the source later leaves previously inserted wording intact.

In an active contract’s settings, an organisation owner can select or clear a complete version of their organisation’s company profile. The selection identifies the organisation on that contract and saves as an attributed revision. A stale form asks the owner to reopen settings, an exact retry preserves the saved revision, and selecting the current value leaves the revision unchanged. Subsequent edits carry the selection forward and restoring a snapshot restores its selection. A copy starts with its own selection open. Use the selected version as the source for the owner’s [company profile variables](templates.md#tpl-004). The owner still confirms any change to the wording.

When the operator enables Companies House, an organisation owner can explicitly look up a public registration number. Send the number to the public company profile endpoint and preview the returned registered name, number, registered office and status. Applying the details fills the editable form. The existing profile save confirms the changes and creates a new version. Keep unavailable fields and manually managed details as entered.

Record the VAT registration number for the country of registration separately from other tax identifiers. The field is optional. For a UK profile, accept the standard nine-digit number with optional GB or XI prefix and the government department format GD followed by three digits. Ignore formatting spaces and use uppercase for the stored UK number. Validate the format locally when saving. With an invalid value, keep the current form entries and create no version. For other countries keep the entered number after trimming surrounding whitespace. Owners can see the VAT value in the saved profile version. Existing versions keep their previous tax identifier and start with an empty VAT field. Applying Companies House details preserves both tax fields. [HMRC VAT number format](https://design.tax.service.gov.uk/hmrc-design-patterns/vat-registration-number/) · [Northern Ireland prefix](https://www.gov.uk/hmrc-internal-manuals/vat-northern-ireland-and-the-eu/vatnieu2100) · [Government department numbers](https://www.gov.uk/hmrc-internal-manuals/vat-government-and-public-bodies/vatgpb9400).

Use the account’s interface language for the company profile, including its fields, validation, lookup preview, save feedback and version navigation. Format saved times in that language and show that they are in UTC. Keep entered details and the registry’s names, addresses, registration numbers and status values in their source language. Switching interface languages leaves existing profile versions unchanged.

**Acceptance.** A profile without an address remains a draft. VAT is optional for unregistered companies. Switch to Russian, open the same version, and correct an invalid field using the translated feedback. Preview a registry match and verify its registered details before saving. Account changes neither alter snapshots nor automatically expose details to the assistant. Save and clear bank details, then reopen the earlier version as the owner. Grant a verified colleague access to the current details and revoke it while their session is open. Deny the next request, historical access and access from another organisation. A viewing grant alone cannot insert the details. Confirm insertion with both grants into the chosen clause, compare the new saved revision and export its exact wording. Revoke the insertion grant or rotate the source while the preview is open and verify no revision is created.

**Evidence.** [Selecting, comparing and restoring company profile versions in a contract](../../tests/requirements/ORG-007/contract-profile.test.mjs), [editing and reading company profiles in both languages](../../tests/requirements/ORG-007/profile.test.mjs), [Companies House preview, apply and feedback](../../tests/requirements/ORG-007/companies-house.test.mjs), [company details inserted as fixed values](../../tests/requirements/TPL-004/company-names.test.mjs), [bank details versions, delegated permissions, atomic insertion and the wording in local chat and Word before and after approval](../../tests/requirements/ORG-007/bank-details.test.mjs) and [bank details in password sessions, local conversations, comparisons and saved client copies](../../tests/requirements/ORG-007/bank-details-limits.test.mjs).

<a id="org-008"></a>
### ORG-008 · M1 · draft · Link parent companies and subsidiaries

Give each legal entity its own profile and permissions. Both owners confirm the relationship. Show accessible group structure and allow selection of the contracting party. Relationships confer no access, details or authority.

**Acceptance.** Reject cycles. Parent membership alone grants no subsidiary documents or private profile. Isolation hides cross-organisation relationships.

<a id="org-009"></a>
### ORG-009 · M0 · verified · Reuse client records

Clients exist independently of projects. Link each client to multiple projects and vice versa, showing only permitted links. With [sharing enabled](#org-006), transfer selected fields without retyping. Keep descriptions and versions local. Matching names or registration numbers never create automatic links.

An owner can create a named client in the organisation directory and link that record to several projects. List only the clients linked to the current project for colleagues with access. A repeated link keeps one association. Treat two records with the same name as independent. Reject links that cross organisation boundaries or refer to an unavailable project or client.

An owner can remove a client link from an active project after confirming the client and project names. Keep the client record, its links to other projects and any names already entered into a contract. The removed link no longer qualifies for project-scoped search or the drafting brief’s client picker. An owner can link the record again. A removal applies to the specific link shown on the form, and an exact retry preserves its original result even after the client is linked again.

In the owner’s client directory, list each client’s accessible linked projects and link to that client’s entry in each project. Identify archived projects and show when a client has no project links. Keep independently created records separate even when their names match.

An owner can rename a client from the organisation directory. Keep the client identifier and project links, and show the current name in the directory, project lists and search. Record the previous name, new name, actor and time in the owner’s client name history. Reject a save based on an older name version and replay an identical request without appending another entry. A save of the unchanged current name leaves the record intact.

From a client in the directory, an owner can choose another organisation they currently own and preview copying its name. Require sharing and a valid session at both ends. Show the originating organisation, the destination and the exact name before confirmation. Copy only the name into a new independent directory record. Leave project links, name history, assessments and notes in the originating organisation. The new record can be renamed and linked in the destination independently, even when its name matches another client there.

Recheck both organisations’ ownership, session policies and sharing versions and the originating name version when confirming. Reject a stale preview without creating a record. In the same transaction record the destination client, originating organisation and client identifiers, authorised versions, acting owner, UTC time and request identifier. Show the actor and time on the destination record without exposing its originating history or creating a live reference. An exact accepted retry under the same sharing policy returns the existing destination client. Turning isolation on blocks further copying and leaves the independent record available under its own permissions.

**Acceptance.** Independently created records remain separate. Preview the name before transfer. Copy it to another owned organisation and verify the new record has no old links or history. Rename either copy independently. Reject an outdated name, isolation or session under either organisation and retries with a changed request. Verify the destination attribution and one committed record after a concurrent retry.

**Evidence.** [Directory links, search, attribution and authorised independent name copies](../../tests/requirements/ORG-009/clients.test.mjs).

<a id="org-010"></a>
### ORG-010 · M1 · draft · Build an evidence-based client profile

Start with internal transaction notes and verified facts. With separate permission and on request, search public business information, matching registry, country and company number. Present dated sources and supporting and conflicting evidence for each proposed addition. Distinguish facts, opinions, unverified reports and corrections. Allow correction, deletion and rechecking. Exclude personal details unrelated to the transaction.

**Acceptance.** Namesakes and unverified negative reviews cannot change profiles or terms. For confirmed late payment, let the author select a negotiation goal and compare payment options for both parties. Use only the authorised profile version and never assign an automatic trust score.

<a id="org-011"></a>
### ORG-011 · M0 · verified · Organise documents in nested project folders

Owners and editors can create, rename and nest folders within a project, apply custom tags and move documents between folders by drag and drop or an accessible Move command. Show the destination path before committing a move. Folder structure does not change project permissions. Keep cross-organisation transfers subject to [LNK-008](connections.md#lnk-008).

Open the project folder browser at its root or a named folder. Show the path back to the root. Owners and editors can create a named child under the current folder and rename a folder in place. Keep folder links stable across renames. Apply the project grant to every folder and reject a parent outside the project. Reusing the same creation request keeps one folder.

The project folder browser lists the contracts in the selected folder or project root. An editor can choose Move and review a complete destination path before confirming. Preserve the document identifier, saved revisions and links. If another editor moved the contract since the current list loaded, ask for a fresh view. Check permission for the document and destination again on submission. A repeated submission of the same move succeeds once.

An editor can drag a contract onto a visible folder or an ancestor in the folder path. Use the same Move confirmation with the destination preselected. Cancelling leaves the placement intact. The keyboard Move action stays available.

Owners and editors can apply and remove project tags on a contract. Show its tags to people with access in the project contract list and folder browser. Applying a matching label keeps a single tag. Tags follow the contract's stable identifier between folders and do not create a contract revision.

Filter the accessible contracts in a project or the selected folder by a project tag. The project tag filter combines with Favourites, and list and card layouts show the same filtered contracts.

**Acceptance.** Move a tagged agreement into a nested folder with the mouse, then move it back using the keyboard. Its ID, revision history, open tabs, tags and clause links survive both moves. Reject cyclic nesting, unauthorised destinations and moves from a read-only archive without losing the original.

**Evidence.** [Folder permissions, tag filters and move recovery](../../tests/requirements/ORG-011/folders.test.mjs) and [Tagged moves with saved revisions, tabs, references and archives](../../tests/requirements/ORG-011/tagged-moves.test.mjs).

<a id="org-012"></a>
### ORG-012 · M0 · verified · Browse, favourite and pin documents

Offer list and card layouts for project contracts and folder contents. Both layouts keep the active folder, filters, order and pending Move destination. Remember the choice for the current browser account and project. A card thumbnail uses the contract title and an excerpt of the first paragraph from its current saved revision. A blank draft shows a title-only thumbnail. Apply project access to titles, thumbnails and controls.

A person with access can add or remove a personal favourite and filter the project list to their favourites. Store the shortcut by account and stable contract identifier. Other project members do not see its state. Check access again when reading or changing the shortcut and treat repeated requests for the same state as success. Favouriting a readable contract does not create or edit a revision.

Owners and project editors can manage shared pins. Display pins in a section of both layouts and apply the favourites filter to pinned entries. Each contract appears once even when both pinned and favourited. Moving the contract within the project preserves both shortcuts.

**Acceptance.** Switch from a filtered list to cards, reopen the project and check the remembered view. A colleague sees shared pins but cannot inspect another user’s favourites. Moving a document keeps both shortcuts valid. Revoking access removes its title and thumbnail from both.

**Evidence.** [Layout, saved thumbnails and retained move selection](../../tests/requirements/ORG-012/layout.test.mjs), [Personal favourites and revocation](../../tests/requirements/ORG-012/favourites.test.mjs), and [Shared pins and project permissions](../../tests/requirements/ORG-012/pins.test.mjs).
