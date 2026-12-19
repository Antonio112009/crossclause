[Home](../../README.md) / [Requirements](README.md)

# Operations and quality

Pilot targets are provisional pending initial load tests. See the [operator guide](../guides/hosting.md).

<a id="ops-001"></a>
### OPS-001 · M0 · verified · Self-host the service

Ship Docker Compose, versioned images, sample configuration without secrets, migrations, readiness checks and first-owner setup without public registration. Separate migration, authentication and application database accounts. Provision the first owner and their first isolated organisation from an operator command. The first-owner operation is atomic and refuses repeats. Record successfully applied database migrations and make a repeated run safe for an already migrated database.

The default single-host deployment publishes the web listener on loopback behind an HTTPS reverse proxy. Keep PostgreSQL on the internal network with a persistent volume. Mount only the secrets each service needs. Start the web service after migration succeeds and use a content-free readiness response to check both database roles and their required schema objects.

The readiness probe checks the organisation members directory, the revision presentation, drafting brief and project template provenance columns and the tables and current availability view used for project templates, their suggested drafting fields, company profiles with standard payment terms, organisation letterheads with cover, contents, footer, watermark, logo and body typography settings and the running header, the organisation logo asset register, clause reactions, saved note selections, clause search, discussion and contract edit notifications, snapshot schedule links, snapshot display label history, snapshot review decisions and saved integrity check runs with the application database role. It checks that the application role can read the private document conversation and saved turn tables. A missing object or unavailable grant yields an empty unavailable response. A ready deployment returns an empty success response.

**Acceptance.** On a clean server without SaaS create a contract, restart and reopen the same version. Missing required secrets block service and identify the missing setting by name.

**Evidence.** [Clean Compose installation over HTTPS, missing secrets by name, closed registration, one-time owner setup and draft recovery](../../tests/requirements/OPS-001/compose.test.mjs).

<a id="ops-002"></a>
### OPS-002 · M0 · draft · Protect data

Encrypt connections, storage and backups. Require a confirmed second factor in the current session for organisations with mandatory two-factor authentication. A session for an account which has enabled two-factor authentication must confirm it before accessing any organisation. Enrolling a second factor does not authenticate other sessions. Read each protected session from the authentication store so expiry and revocation take effect on the next request. Prohibit public file access, limit login attempts and verify the origin of modifying requests.

For a throttled authentication request, return HTTP 429 with a positive `Retry-After` delay in seconds and prevent caching. In the sign-in and second-factor forms, display the remaining delay in the interface language and leave the fields available. Pause submissions for the affected action until its delay expires. Keep the alternate verification method and the return to sign-in available.

Mask password fields by default and let the user show or hide what they just entered using a keyboard-accessible control. Mask the field again when it is submitted. Keep password manager autocomplete working. For a new password show whether it has 10–128 characters, an uppercase letter, a lowercase letter, a digit and a symbol. Apply the same rules during invitation registration and first-owner provisioning. Continue to accept existing credentials at sign-in. Offer a way to return to the sign-in form from a second-factor challenge and to cancel an unfinished enrolment by signing out.

Allow a signed-in user to leave first-time enrolment and open Home. Before confirming a second factor, show only organisations the account may access using a password. Allow the user to start a clearly labelled trial organisation with password access. Existing organisations and organisations created through ordinary provisioning require two-factor authentication by default. From within a trial organisation, an owner can enrol a second factor and require it for the organisation. An owner with a confirmed factor can change that requirement in the organisation settings. Record each change with its previous state, author and time. The new policy takes effect on subsequent requests, including downloads and live editing.

**Acceptance.** Revoked sessions cannot open files. Reject external writes without valid verification. Diagnostics contain no contract text.

**Evidence.** [Current-session checks on a protected Word file](../../tests/requirements/OPS-002/protected-files.test.mjs), [password and enrolment controls](../../tests/requirements/OPS-002/password-controls.test.mjs), [authentication rate limits and retry controls](../../tests/requirements/OPS-002/auth-retry.test.mjs) and [trial access and organisation two-factor policy](../../tests/requirements/OPS-002/organisation-two-factor.test.mjs).

<a id="ops-003"></a>
### OPS-003 · M0 · draft · Keep an audit trail

For access, permission changes, imports, exports, decisions, agent calls and transfers, record actor, UTC time, organisation, operation, result, resource and revision IDs and requestId. Give owners read-only access within their organisation.

Record successful project invitation creation, acceptance and revocation, and removal of project access. Write each event in the same transaction as the change and show it to organisation owners on the project's access page. Record account, project and request references without email addresses, invitation secrets or document text. Retries retain a single event for each state change.

Record an organisation membership removal in the same transaction as the change. Keep the affected account, the membership it belonged to, the owner who removed it, the time and the request identifier. The organisation's owners can read this history in the members directory. Record restoration against the exact removal event, with the restoring owner, UTC time and request identifier. Keep email addresses and invitation secrets out of the membership history. An exact retry adds no further event.

Record each [organisation role change](workspace.md#org-002) in the same transaction as the change and its invitation closures. Keep the affected membership period, account, previous and new roles, acting owner, UTC time and request identifier. Let the organisation's owners read the events in the members directory. Keep email addresses and invitation secrets outside the role history. An exact retry retains one event.

Record client links and removals with the project, client record, link identifier, acting owner, UTC time and request identifier. Keep a single result per request, including when a link already existed. Owners can read changes to the links in the project’s client history, including after archiving.

Record independent [client name copies](workspace.md#org-009) with their destination directory record.

When a Word or PDF copy is ready to return, record its format, authenticated account, UTC time, scope, contract, snapshot, saved revision and a server-generated request ID. Recheck project edit access when committing the event. Organisation owners can read the project's document export history. An event records that the server prepared the copy. Contract content and authentication material stay outside this history.

Record a completed PDF preparation for the editor's saved-revision page view in the same project history. Identify the exact revision and request, distinguish it from a named snapshot copy and omit the snapshot ID. Require the current session and project export permission before returning the completed file. A failed, incomplete or denied preparation records no successful event.

Record an internal Markdown integrity report download in the same project history with a distinct report format. Keep the report's named snapshot and saved revision, and return the event's request ID with the download. Recheck the session and project export grant after preparing the report. Require the committed audit event before returning the file, including for archived projects. An unauthorised request, a failed preparation or a metadata-only request leaves no successful event.

**Acceptance.** Trace an export to its initiator and revision without content, keys or full prompts. The ordinary application role cannot rewrite history.

**Evidence.** [Attribution and access for Word and PDF preparations](../../tests/requirements/OPS-003/word-export.test.mjs) and [audit events for named-snapshot Markdown downloads](../../tests/requirements/OPS-003/integrity-export.test.mjs).

<a id="ops-004"></a>
### OPS-004 · M0 · draft · Restore an installation

Automate daily consistent backups of database, files and configuration. Store keys independently. Pilot targets are at most 24 hours of data loss and four hours to recover. Take a separate pre-upgrade backup.

Provide an operator command for the single-host Compose database. Capture one consistent PostgreSQL archive with the roles' object ownership and grants intact. Publish it in the chosen backup directory with a UTC timestamp, the application version and checksums after the dump succeeds. Keep configuration and key material outside the database archive. Return a failure without publishing a partial backup.

On a systemd host, offer an opt-in daily timer for the installation backup command. Run it as the Compose operator on the host. Require an explicit installation directory and a marker on the configured backup volume so a missing mount fails visibly. Catch up one missed run when the timer resumes. Record the command result in the service journal and keep the standard manual pre-upgrade backup available.

Offer an installation backup for the supported single-server Compose deployment. Publish the database archive and a separate, checksummed set of recovery settings as one completed directory. Capture the deployed web image, origin, published loopback port and local chat setting, the actual web and database image identifiers, and the enabled PDF and Companies House overlays. Include the renderer image settings when deployed. If the web service is stopped, record its configured loopback binding. The database archive covers the documents and assets stored in PostgreSQL. Read only the recovery settings from the selected Compose containers and keep authentication material, environment files and reverse proxy configuration on the operator’s separate protected storage. Check the selected containers and settings before and after the dump. A change or incomplete capture leaves no published installation backup. The database-only command remains available.

When the scheduled backup unit fails, including before the dump because the backup mount is missing, run a separate host alert service under the same operator. Write an error to the journal and atomically replace a private last-failure record in an owner-only directory on the host’s state storage. Use the operator’s XDG state directory or its default. Accept spaces in the operator’s home, installation and backup paths. Include the backup unit, UTC failure time and a bounded result category. Offer an optional local operator hook that receives only this record on standard input. Record the failure before invoking the hook, report a delivery failure in the alert unit and bound its running time. A successful backup does not send an alert. The record identifies the most recent failure even after a later backup succeeds.

Provide a Compose operator command that stages a database recovery in a newly allocated local Docker volume. Accept a completed archive from the database backup command, validate both checksums and require the separately supplied database secrets. Use the installation's pinned PostgreSQL image in a temporary container without a network or existing installation volume. Recreate the application database roles and restore the archive in one transaction, preserving ownership, grants and the migration ledger. Return the staged volume name and report the archive version and elapsed recovery time after the database shuts down cleanly. On failure report the failed stage without contract data and remove the temporary container and volume. If Docker cannot remove them, report the remaining resource identifiers. For an installation backup, also validate both recovery settings files before allocating a volume and reject a change or removal before returning it. Continue to accept the original database-only format. The Compose recovery walkthrough uses this command and verifies the recovered data and access before disposing of the fixture volume.

**Acceptance.** Recover the known, non-secret Compose settings and restore revisions, permissions, attachments and audit trail in isolation. Verify hashes, elapsed time and denial to an unrelated user. Trigger the backup alert for a missing mount or failed dump, including without a configured hook. A failing hook leaves the failure record available and does not change the backup outcome. In required Linux verification, run the supplied user units under a disposable operator. Confirm that a missing backup marker prevents the backup command from running. For a failed command with an installed hook, verify the recorded failure, the hook input and the separate alert result. Seed the persistent timer with a missed run and confirm that it starts one successful backup without changing the last failure record.

In the self-hosted database walkthrough, restore draft hashes, a completed check, a saved letterhead logo and a fixed-revision Word export event to an isolated database. Compare the logo bytes against the original digest and confirm that the saved letterhead still identifies the asset. Compare the event’s revision, snapshot, actor, request and timestamp between the backup source and restore. Check that the restored owner can read the event and logo and an unrelated account cannot. Report elapsed fixture recovery time.

Attach the staged volume as an external volume in a separate Compose project. The recovery walkthrough starts the web service on a separate loopback HTTPS origin. It checks that an original owner can sign in and open the fixed revision and that an authenticated owner of a different organisation cannot open or export it. Report the elapsed time through these application checks separately from the database stage.

Run the isolated renderer walkthrough in the required verification cycle. Start the default deployment for first-owner setup and draft creation, then enable the renderer on restart with the same database volume. Read the saved-revision PDF from the editor and verify its text before backing up. Restore the editor preparation and named snapshot exports with the rest of the history. Check that the editor preparation names the saved revision without a snapshot ID. Re-enable the renderer from the captured settings on the recovered installation. Check that the restored owner can download the named snapshot PDF and prepare the saved revision in the editor, and that both show the saved text. Deny both operations to an unrelated authenticated user. Confirm that only the authorised operations add export events to the recovered history.

**Evidence.** [Backup publication and rollback on failure](../../tests/requirements/OPS-004/archive.test.mjs), [installation settings and failed-capture cleanup](../../tests/requirements/OPS-004/installation-backup.test.mjs), [host failure alerts and scoped delivery](../../tests/requirements/OPS-004/backup-alert.test.mjs), [scheduled catch-up and alert activation under a Linux user manager](../../tests/requirements/OPS-004/systemd-rehearsal.sh) and [staged recovery and failed-volume cleanup](../../tests/requirements/OPS-004/restore.test.mjs). The [Compose walkthrough](../../tests/requirements/OPS-001/compose.test.mjs) exercises the PostgreSQL restore in an isolated container.

<a id="ops-005"></a>
### OPS-005 · M0 · draft · Manage retention

Owners set retention by data type and explicitly confirm deletion after reviewing dependencies. Legal holds block purging. Clear indices, caches, derived data and files on deletion. Account for backup expiry.

During isolated database recovery, accept an independently retained journal of confirmed integrity-run deletions. Validate the entire versioned journal before allocating the recovery volume. Each entry identifies the organisation, project, contract and run. Apply the journal in one transaction before returning the staged volume. Remove the matching runs and their notification receipts and detach retry links from surviving runs. Keep other runs, contract revisions, snapshots and audit events. Accept repeated entries and entries for records absent from the archive. A malformed journal or replay failure prevents the recovery volume from being returned.

Accept a versioned deletion journal directory that keeps one record per operation. Replay only completed operations. Ignore cancelled operations and refuse recovery while any operation is pending. Validate the marker, record names and contents, and reject unexpected files before allocating a recovery volume. Hold the journal directory lock throughout staging to exclude a simultaneous change by the deletion operator. Preserve support for the single-file journal.

Require the operator to select the deletion record before recovery. Accept the retained journal or an explicit declaration that there is no deletion journal for the source installation. Require this choice before allocating a recovery volume. A declaration of absence applies only after the operator has checked for deletions made after the backup as well as those already known when it was taken. If the archive contains recorded completed integrity-run deletions, require a journal that covers each known run in its exact organisation, project and contract. Reject an absent or incomplete journal before returning the restored volume. Keep archives without a deletion ledger recoverable and retain the existing journal formats.

Accept a second journal directory format that records both integrity runs and internal discussions. Preserve the existing single-file and first directory formats for integrity runs. Identify a discussion by its exact organisation, project, contract and note identifier. Replay completed discussion deletions in the same recovery transaction as integrity-run deletions. Remove the matching note, replies, reactions and their notification receipts while preserving other discussions, contract history and the deletion request and outcome. Skip repeated records and discussions already absent. When the archive contains a completed discussion outcome, require a matching discussion entry even if an integrity-run entry has the same identifiers. A pending record of either type prevents recovery. Report separate removal counts for the two types. The integrity-run deletion command can continue to use a journal in either directory format.

**Evidence.** [Scoped integrity-run and discussion deletions replayed before recovery](../../tests/requirements/OPS-005/deletion-replay.test.mjs) and [recovery refusal for an absent or incomplete deletion journal](../../tests/requirements/OPS-005/deletion-operator.test.mjs).

In project settings, owners can review counts of contracts, saved revisions, named snapshots, internal notes and stored integrity runs for the selected project. Keep the same inventory available while the project is archived. Show a load failure separately from an empty project. Counts describe the primary database records in these categories. Files, indices and backups require their own verification before a purge.

An organisation owner can review an individual completed integrity run that is due under the current retention period. Show its contract, snapshot, saved revision, completion time and the number of retries that reference it. After an explicit confirmation, append an attributed deletion request with the exact run, policy version, hold version and request identifier. Show the recorded request in the review while the run remains eligible under the same policy and hold versions. A changed policy or hold requires fresh confirmation. Check project access, completion, the retention period and the preservation hold again when recording a request. Reject confirmation from a stale policy or hold version. Retrying the same request retains a single record. The application role can read and append permitted requests and their metadata. The [readiness probe](#ops-001) checks that the application role can query the candidates and request register.

**Evidence.** [Owner confirmation and immutable scoped requests for completed checks](../../tests/requirements/OPS-005/integrity-deletion-request.test.mjs).

Show the reference of a recorded deletion request to the owner. A Compose operator can complete a single confirmed request using the organisation, project and request identifiers and the independently retained journal directory. Before editing the database, durably publish the pending operation while holding the same directory lock as recovery. Recheck the confirming owner, the exact completed run and the current policy and hold in the deletion transaction. A stale confirmation cancels the operation. Remove the run and its notification receipts, detach surviving retries and record the outcome in one transaction. Keep the confirmation and the attributed outcome. Publish the final journal state after the transaction commits. If the result is uncertain, preserve the pending record and reconcile it from the stored outcome on an exact retry. The application role cannot run the operator action.

**Evidence.** [Operator deletion, interrupted commit and journal replay](../../tests/requirements/OPS-005/deletion-operator.test.mjs).

A Compose operator can report the backup expiry for a completed integrity-run deletion using its organisation, project and request identifiers and one protected backup directory. Allow an explicit retention period in elapsed days at backup publication. Store the resulting UTC date with checksums tied to the archive and keep existing archives usable. Inspect the archived table data for the exact organisation, project, contract and run without restoring it or printing the data. Report the latest scheduled expiry of matching archives that are still present. Distinguish no matching archive, a past-due expiry, and an unknown expiry caused by an unreadable archive, an incomplete inventory, or missing or invalid retention metadata on a matching archive. A schedule does not certify destruction. The report is limited to the selected directory.

**Evidence.** [Exact archived run matching and scheduled, overdue and unknown backup expiry](../../tests/requirements/OPS-005/deletion-operator.test.mjs).

Let the operator publish the backup expiry report for the exact completed deletion. Keep the inspection time, aggregate result and scheduled expiry without retaining paths or archive contents. A later inspection supersedes an earlier report, and a slow earlier scan cannot overwrite a newer one. Project owners can open a paginated list of completed check deletions from the deletion review, including for archived projects and after the deleted result disappears. Show the request reference, deletion time and the date and state of the latest published inspection. Distinguish an unpublished report, no matching backups, an unknown expiry and a scheduled expiry that has passed. The result applies to the inspected directory and time. Only current organisation owners can read these records in the application, and application roles cannot publish or rewrite reports.

**Evidence.** [Operator publication and superseding inspections](../../tests/requirements/OPS-005/deletion-operator.test.mjs) and [owner-only history and report pagination](../../tests/requirements/OPS-005/integrity-deletion-request.test.mjs).

An organisation owner can place or release a preservation hold on a project, including an archived project. Require a reason and show the current state and its attributed history in project settings. Keep each decision as an immutable event. A retry preserves the event for that request and a competing change requires the owner to reopen the settings. A hold stays attached to the project across archive and restoration.

In project settings, an organisation owner can set independent retention periods for the archived project, internal discussions and completed integrity runs. Accept one to 36,500 days per category, with an empty field meaning no scheduled review. Append each changed policy with its author, UTC time and request identifier. An exact retry retains the original event, and a competing edit requires the owner to reopen settings. Keep the settings available in archived projects.

Show when the archived project reaches its review date and how many discussions and completed checks have reached their configured periods. Measure from archiving, the latest recorded discussion activity, or completion of a check, respectively. Use elapsed days of 24 hours. An active preservation hold suspends the due dates and counts. These settings flag data for review, and deletion still requires explicit confirmation after dependency review.

From project settings, an organisation owner can open a read-only deletion review for an active or archived project. Show current counts for its contract inventory, indexed current clauses, export audit events and project template versions referenced by its contracts. Identify linked organisation client records, distinct letterhead versions and distinct logo assets pinned in its saved revisions. These organisation resources are shared and require separate decisions. Show the archive and preservation hold state from the same database snapshot as the counts. Keep private conversations outside the counts and identify them as a separate review dependency. Require the operator to establish which backups are affected and when the latest affected backup expires. Reject non-owners and unavailable projects. A failed review displays an unavailable state.

An organisation owner can open a paginated review of due internal discussions from the retention settings of an active or archived project. Use the same due rule as the settings count. Show the contract, saved anchor revision, latest applied discussion activity, and counts of replies and current reactions. Link to the exact discussion in the contract’s internal notes, including notes on removed clauses. Keep discussion text in the internal notes view. Recheck ownership, current policy and hold on each page. Distinguish a paused or unscheduled review from an empty list.

An organisation owner can explicitly confirm a deletion request for one due internal discussion after reviewing its anchor and dependencies. Keep an immutable event with the exact discussion, saved anchor revision, policy and hold versions, latest applied activity position, number of reactions reviewed, confirming owner, UTC time and request identifier. Keep discussion text in internal notes. Recheck ownership, eligibility and the reviewed values when accepting a confirmation. Reject a changed policy, hold, discussion activity or reaction count and require a fresh review. An exact retry returns the original result, and concurrent confirmations of the same reviewed state retain one event. Show the recorded request while the discussion remains eligible under the same reviewed state. Confirmation records the request and leaves the discussion available. The [readiness probe](#ops-001) checks access to the candidate view and the request register.

**Evidence.** [Exact discussion confirmations, stale-state refusal and owner-only attribution](../../tests/requirements/OPS-005/discussion-deletion-request.test.mjs).

A Compose operator can execute one confirmed internal discussion deletion by organisation, project and request reference. Use the same independent journal directory and lock as integrity-run deletion and recovery. Upgrade a first-format directory to the second format under that lock before publishing a discussion operation. Each operation has a stable identifier. Durably publish a pending record before deleting any data. Recheck the confirming owner, the retention policy and preservation hold, the saved anchor, the latest applied discussion activity and the reviewed reaction count in the deletion transaction. A stale request records a cancelled outcome. A completed request removes the discussion, replies, reactions and their notification receipts from the selected project and its search results. Keep the request and outcome for audit. Preserve other discussions, contract history and data in other organisations. Publish the outcome after the transaction commits. Keep an unresolved pending record after a failure and reconcile it from the database outcome on retry. Only the database operator can execute the deletion.

**Evidence.** [Operator discussion deletion, concurrent changes and interrupted journal recovery](../../tests/requirements/OPS-005/deletion-operator.test.mjs).

**Acceptance.** Archiving is reversible. Purged content disappears from search. Replay deletion records before reopening a restored installation. Show when the last affected backup expires.

**Evidence.** [Project inventory and deletion review before archive and after restoration](../../tests/requirements/OPS-005/project-inventory.test.mjs) and [owner-only hold history, conflicts and archive handling](../../tests/requirements/OPS-005/holds.test.mjs), and [retention periods, paginated discussion review and preservation holds](../../tests/requirements/OPS-005/retention-periods.test.mjs).

<a id="ops-006"></a>
### OPS-006 · M0 · verified · Support comfortable reading

Prioritise desktop, then tablet. Phones focus on reading and references. Full mobile editing is deferred. See [themes](interface.md#ux-001). Wide screens show the outline on the left, a white page with limited line length centrally and findings or a [linked clause](connections.md#lnk-007) on the right. Read hides panels and editing controls while retaining links. Restore panels and position on return. Preserve position on narrow screens. Support keyboard navigation, visible focus, screen reader labels, 200% zoom and non-colour status cues.

Switching a working draft from Write to Read folds both panels and centres the document. Open the outline or a reference as an overlay while reading. Opening the inspector overlay from the toolbar moves focus into it. Escape returns focus to the toolbar control without scrolling the document. Returning to Write restores its previous panel visibility. Keep the current reading position and editor selection through the change in layout and while comparing saved passages in a separate tab.

**Acceptance.** At 768 and 1440 px toggle Read halfway through a long contract, inspect a finding, compare passages and return to the selection without mouse or lost text. At 360 px read a clause and return from a link.

**Evidence.** [Keyboard reading, findings, comparison and reference overlays at desktop, tablet and phone widths](../../tests/requirements/OPS-006/read-view.test.mjs) and [legibility at 200% zoom](../../tests/requirements/UX-010/layout.test.mjs).

<a id="ops-007"></a>
### OPS-007 · M0 · verified · Measure performance

After warm-up on 4 vCPUs, 8 GB RAM, SSD, 100,000 clauses and ten concurrent users, target server p95 of one second for search, 500 ms for clause saves and two seconds for queueing a check.

Provide an opt-in benchmark using a disposable database seeded with 100,000 fictional clauses and ten authorised editors. After warm-up, alternate scoped searches with saves to separate drafts. Report duration, sample count, p50, p95, error totals and final revision checks for each operation. Mark shorter smoke runs and the absence of the HTTP layer or review queue in adapter measurements. In the combined adapter workload each editor also enqueues selected structural checks on a fixed snapshot every tenth search and save cycle. Run a concurrent worker and report queue submission latency, successful completion on the exact revision and any jobs left pending.

Offer a separate opt-in HTTP workload on a disposable self-hosted installation. Sign in ten synthetic editors through the normal second-factor flow. Measure production search, clause autosave and check-submission requests over HTTPS. Confirm search results by scope, reopen each last acknowledged revision and check that queued work finished on its pinned revision. Report HTTP resource timing separately from adapter measurements and label shorter smoke runs.

The verification cycle runs shortened adapter and HTTPS workloads against disposable fixtures to exercise concurrent saves, search and structural reviews. The full-duration command applies the performance budgets. The short verification runs check scope, samples, errors, persistence and queue completion.

**Acceptance.** Publish workload and 15-minute results. Check latency, errors and lost writes during background review.

**Evidence.** [Current adapter and HTTPS workload smoke tests](../../tests/requirements/OPS-007/concurrent-workspace.test.mjs), [executable validation of the full HTTPS measurement](../../tests/requirements/OPS-007/published-workload.test.mjs) and the [15-minute adapter and HTTPS performance report](../performance/2026-12-17-workspace.md).

<a id="ops-008"></a>
### OPS-008 · M1 · draft · Control external processing

Block external contract transfers by default. Owners approve providers, purposes, projects, fields, retention and spending limits. Show destination and volume before sending. Offer local inference separately. Include external MCP clients.

**Acceptance.** Observe no outbound contract data without permission. Local failures never silently fall back to cloud. Explain stops at limits.

<a id="ops-009"></a>
### OPS-009 · M1 · draft · Handle untrusted data

Validate file types and sizes before and after unpacking, isolate parsers and block active content. Restrict URL destinations including redirects. Treat source text and tool output as data.

**Acceptance.** Embedded instructions cannot trigger a tool. Block disallowed redirects and automatic loading of external DOCX links.
