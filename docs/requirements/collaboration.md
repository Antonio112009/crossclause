[Home](../../README.md) / [Requirements](README.md)

# Team collaboration and notifications

Use [project roles](workspace.md#org-002) for collaboration. The initial scope covers authenticated colleagues inside Crossclause.

<a id="col-001"></a>
### COL-001 · M0 · verified · Share an internal document link

Copy a link to the current draft, an immutable revision or a specific clause. Clearly label live and fixed links. Recipients sign in with their own accounts. A link neither grants access nor changes roles. Apply [access checks](workspace.md#org-004) before returning previews or joining a live session.

The editor can copy a link to the saved working draft, the currently displayed saved revision or the selected clause. A clause link retains its stable ID and carries the revision number when copied from a fixed revision. Preserve a valid internal destination through sign-in and second-factor enrolment or challenge. A fixed revision opens read-only, including for editors. If the selected clause is absent, show a clear message and offer a deliberate return to the containing draft or revision.

**Acceptance.** An editor opens the linked draft, a reader sees the same text without editing rights and an unauthorised account sees no document details. A revision link stays fixed. Removed clauses never redirect silently to a different clause with the same number.

**Evidence.** [Contract link and Chromium acceptance tests](../../tests/requirements/COL-001/links.test.mjs).

<a id="col-002"></a>
### COL-002 · M0 · verified · See who is working in the document

Show the names of connected colleagues, viewing or editing state, arrival and departure, and labelled live cursors and selections. Distinguish the working draft from historical views. Let users hide cursor overlays without hiding changes. Keep transient presence separate from [revision history](drafting.md#doc-014).

List colleagues connected to the same working draft and show whether each is editing or viewing. Show an account once, even if it has several tabs open. Historical views do not enter the list. Renew presence while the authorised connection is active and remove it when the connection closes or its lease expires.

Show an editor's name at their caret and mark their selection in the shared revision. Show its clause number in the colleague list. Publish positions from the saved editor state and display them on the corresponding revision so that intervening edits cannot move an overlay to the wrong text. Let each viewer switch off the markers while keeping document updates and the colleague list active.

**Acceptance.** Two editors see each other’s names and positions without relying on colour. Reconnection does not duplicate participants. A disconnected participant expires after a bounded timeout. Revocation ends live access and removes presence. No presence data enters client files.

**Evidence.** [Presence lease and Chromium acceptance tests](../../tests/requirements/COL-002/presence.test.mjs).

<a id="col-003"></a>
### COL-003 · M0 · verified · Co-edit a shared draft

Stream authorised changes to everyone viewing the same draft without manual refresh. Merge independent edits, including edits in different spans of one clause. Preserve structural IDs, references and anchored discussions. Flag incompatible replacements and deletion-versus-edit conflicts for explicit resolution. Display local pending, synchronising, saved and conflict states under [autosave](drafting.md#doc-003).

When a save encounters a newer revision, reconcile changes against their shared base. Save independent edits together, including changes in separate spans of one clause. Carry forward compatible formatting, paragraph breaks and references. When edits overlap, the editor can compare and choose between both versions without leaving the draft. Treat a monetary amount as one value when detecting competing changes. If a clause was removed or both sides moved shared clauses into different orders, show the alternatives and require a choice. Save the resolution against the revision displayed in the comparison.

When conflicting edits include a clause merge, present the connected surviving and removed clauses together. Choosing a version applies that version’s wording, clause identities and origins for the entire connected group. Apply independent edits outside the group through ordinary reconciliation. A source retained in the chosen version keeps its original identifier. Link targets therefore resolve against the chosen structure.

The working draft receives newly saved content over a same-origin connection. Show updates to readers and editors whose local draft is up to date. Keep unsaved edits open and reconcile them against the newer revision on save. Reconnect after an interrupted connection and pick up the latest authorised draft. Keep historical views fixed. Recheck the session and project grant during the connection and remove the working view if access ends. When only the sign-in session ends, follow the [recovery rules for unsaved edits](drafting.md#doc-003).

**Acceptance.** Edit different sentences at once and verify both clients converge after reconnecting. Concurrent replacement of the same price exposes both values without concatenating or silently choosing one. Readers receive changes but cannot write. Disconnecting or retrying never duplicates a confirmed edit. Merge two clauses offline while a colleague edits or removes one of them. Review both structures together and confirm that either choice preserves the selected wording and anchors alongside an independent edit elsewhere.

**Evidence.** [Reconciliation and Chromium co-editing acceptance tests](../../tests/requirements/COL-003/co-edit.test.mjs).

<a id="col-004"></a>
### COL-004 · M0 · verified · Discuss clauses in threads

Extend [internal notes and assignments](drafting.md#doc-013) with replies, reactions, @mentions of eligible colleagues, reassignment, resolution and reopening. Show author and time per contribution. Anchor threads to a clause or text range and retain the original revision for context. Reactions never constitute approval. A mention triggers an [internal notification](#col-005) without changing permissions.

A collaborator can assign a discussion to an eligible project colleague or to themselves, reassign it or clear its assignee. Show the current assignee and the attributed changes in the thread. Assignment leaves its open or resolved state unchanged. Keep existing assignments read-only in archived projects.

An authorised colleague can reply, resolve or reopen an internal note on a current or removed clause. Show the current state and a chronological record of replies and state changes. A reply leaves the current state intact. Record each accepted action once, including after a retry, and keep both the original note and its anchor intact.

An authorised collaborator can add or remove a Useful or Acknowledged reaction on an internal clause note. Show counts and the recorded names and times of current reactions. Each colleague can change their own reaction independently, including on an orphaned note. Repeating the same action preserves the count. Archived projects show existing reactions read-only.

When replying, a collaborator can choose a colleague with current owner, editor or reviewer access to the project. Display the selected @mention separately from the reply text and retain the recorded name in the thread history. Reject an ineligible recipient when saving, including one whose access ended while the reply was open.

**Acceptance.** Reply to a clause comment, mention a reviewer, assign the question and react. Move the clause, resolve and reopen the discussion. If its anchor disappears, retain it in the orphan list. Exclude unauthorised recipients from suggestions and block direct mentions. Keep threads out of client exports.

**Evidence.** [Attribution, editing continuity, resolution and export isolation](../../tests/requirements/COL-004/discussion-continuity.test.mjs), [current and revoked mention eligibility](../../tests/requirements/COL-004/mentions.test.mjs), [assignment](../../tests/requirements/COL-004/assignment.test.mjs) and [reactions on removed clauses](../../tests/requirements/COL-004/reactions.test.mjs).

<a id="col-005"></a>
### COL-005 · M0 · verified · Use the in-app Notification Centre

Show unread counts and a chronological inbox with filters for organisation, project, urgency and event type. Support read, unread and mark-all-read within the selected scope. Include colleague edits, mentions, replies, assignments and approval requests. As modules become available, include completed or failed analyses, new contradictions, material risks, [legal source changes](evidence.md#law-009) and [budget warnings](models.md#mdl-003). Explain impact and link to the relevant clause, change, task or run. Group routine edits, deduplicate retries and keep urgent warnings distinct. Delivery is internal only.

The organisation selector lists the workspaces the current session can open. It shows names without cross-organisation counts or activity. Changing organisation opens its own inbox and starts with its default filters. Recheck access to that inbox, including when restoring browser history.

An organisation's inbox shows a colleague's reply to a clause note authored by the signed-in user. Each reply appears once and links to the original discussion. Count unread replies in that organisation. Mark an individual reply read or unread independently of the discussion state. Recheck access to the project and note when listing, counting or changing a reply notification.

Filter discussion replies by accessible project and unread status. Show the unread count for the selected project or the organisation. Mark all replies in that scope read in one action, including older replies beyond the current page. Recheck access and ownership of each notification while applying the action.

Show a mention in the same internal inbox with a direct link to its discussion. If the recipient also authored the original note, show one notification for that reply. The project, unread and event-type filters apply to both the list and bulk read action. Hide a mention after the recipient loses access to the discussion. Show a new assignment to its eligible recipient with a direct discussion link. Self-assignment and repeating the current assignment create no notification. Recheck access after revocation. In the same inbox, notify the requester once when a saved check run completes or fails. Link to that run and distinguish successful completion from failure and retry. Apply project, type and unread filters and allow read state changes without changing the check run. Revoked access removes the event from the list and count.

Show a pending snapshot review in the organisation inbox for the owner and reviewers who can act on its active project. Exclude the submitter from this notification and keep their request visible in the review queue. Show the requester and link to the exact submitted snapshot. Count each request once per recipient. Support the same project and event filters and personal read state as other notifications. A decision, archive or loss of access removes the notification and its count without changing the saved review.

Notify the current assignee of a structural finding when an authorised reviewer assigns it to them. Identify the assigner and link to that finding under the saved revision and rule version. Use the first named snapshot of that revision for the link. Treat repeated assignments to the same person as one event and omit self-assignment. Reassignment, clearing, archive or loss of access removes the event from the previous recipient's list and count. Apply the same independent receipt, project, urgency and unread controls as other notifications. Reading the notification leaves the assignment and review decision intact.

Classify failed checks, completed checks with action-required structural findings, pending review requests and assignments as requiring attention. Replies, mentions and ordinary check completions are routine. Show the attention label beside the corresponding notification. Combine the urgency filter with project, unread status and event type in the list and unread count. Apply the same urgency selection to Mark all read, including items beyond the displayed page. The inbox and its read-state controls follow the viewer’s interface language.

Browse older notifications in the same project, status, event and urgency scope. Keep the unread total and mark-all action scoped to the complete filtered inbox. Newly arrived notifications stay on the newest page and do not repeat or displace items on an open older page. Recheck permissions for each page, including when browser history returns to the inbox.

Show routine updates for saved text or structure changes by a colleague on a contract the viewer created. Group saves by contract, colleague and a 15-minute UTC interval. Show the number of saved changes and link to the latest fixed revision in that group. A retry or a save of identical wording does not add a change. Reading the group acknowledges its displayed revisions. A later change may make that group unread again. Keep the group’s place in the inbox stable as its count grows. Apply project, type, priority and unread filters, and recheck access on listing, counting, marking and opening the revision.

For a completed saved structural check with action-required findings, show one attention item to the requester. Show the number of such findings and link to the fixed run for the next action. Use the same read state and project permissions as the ordinary check completion. Acknowledging the alert leaves the findings and saved check unchanged.

**Acceptance.** A burst of edits creates a grouped update, while a new material risk remains separately visible with a reason and suggested action. Marking all attention items read leaves routine items unread. Reading an alert does not resolve its finding. Respect [isolation](workspace.md#org-006) even in counts and recheck permissions before display and navigation. No email, Telegram, Slack or other external notification is sent.

**Evidence.** [Organisation switch, scoped pagination and read receipts](../../tests/requirements/COL-005/replies.test.mjs), [mentions](../../tests/requirements/COL-004/mentions.test.mjs), [assignments](../../tests/requirements/COL-004/assignment.test.mjs), [review requests](../../tests/requirements/COL-005/review-requests.test.mjs), [check progress and language](../../tests/requirements/COL-005/check-runs.test.mjs), [structural finding assignments and personal read state](../../tests/requirements/COL-005/finding-assignments.test.mjs), [grouped colleague edits and fixed revision links](../../tests/requirements/COL-005/colleague-edits.test.mjs) and [attention alerts from saved check findings](../../tests/requirements/COL-005/check-attention.test.mjs).
