[System architecture](architecture.md) / [Requirements](requirements/README.md) / [Delivery](roadmap.md)

# PostgreSQL database design

The first migration implements the account, organisation and membership tables. The remaining names describe logical storage. Use UUID identifiers, UTC timestamps for events, dates for contractual effective periods, decimal amounts with explicit currency and integer token counters. Maintain versioned validation schemas for structured JSON. Database constraints protect identities and ownership even if application validation fails.

## Ownership and key paths

For organisation tables include organisation_id in every primary or unique key used by a foreign key. For project-owned rows carry project_id through the same chain. The following table abbreviates those common columns. Uniqueness is scoped to the owner unless explicitly global.

| Tables | Key fields and relationships | Integrity rule or index |
| --- | --- | --- |
| account, session, membership, invitation | account_id, organisation_id, role, revoked_at, expires_at | Global account ID, unique membership pair, hashed single-use invitation token |
| organisation, exchange_grant, company_profile_version | isolation, policy_version, actor, direction, action, version | Explicit source and destination, revalidate both policies. Unique profile version |
| project, project_grant, folder, document_tag, favourite, pin | project_id, account_id, parent_folder_id, document_id | Recursive cycle check under a project lock. Index folder and modified time. Personal favourites, shared pins |
| party, party_version, project_party | party_id, version, permitted attributes | Many-to-many links inside one organisation. No global unique client name |
| document, draft_head, change_event, checkpoint | document_id, head_seq, base_seq, actor_id, operation_id, origin, payload | Unique document sequence and operation ID. Index events after checkpoint. Presence is ephemeral |
| revision, clause, clause_version, clause_lineage | revision_id, document_id, clause_id, parent_id, position, content_hash | Unique revision number per document. Unique clause per revision. Composite parent FK within revision. Ordered siblings |
| schedule_link, reference_edge, discussion, comment | source and target revision and clause keys, range anchor, quoted text digest | Explicit same-scope FKs. Index each edge direction. Orphan unresolved anchors rather than reattaching by number |
| template_version, style_version, field_definition, field_value | version, type, expression, origin, display format | Immutable version pins, dependency cycle validation and typed decimal arithmetic |
| snapshot_manifest, file_object, export_job | revision_id, style_version, immutable dependency manifest, object key, checksum | Private storage with unique opaque keys. Downloads recheck grants. No public object address |
| source_version, rule_version, rule_source, pack_member | jurisdiction, effective period, source locator, checksum, release status | Unique source version, reverse index on source for legal alerts |
| review_run, check_run, finding, finding_source, decision | revision_id, manifest_hash, check_id, rule_version, actor_id | Unique run step, index open findings by revision and priority. Decisions append only |
| scenario_version, scenario_dependency, simulation_round | run_id, role, input_version, referenced clause or field, round | Reverse dependency index. Unique run, side and round. Restrict each role’s context |
| conversation, message, context_source, preference, agent_action | scope, owner_id, revision, initiator, resulting change | Link each derived artefact to restricted inputs. Check all grants on retrieval |
| model_binding, budget_period, reservation, usage_event | provider, requested and resolved model, tariff version, currency, call_id | Unique provider call per connection. Lock budget period before reserving |
| negotiation_round, incoming_change, amendment_effect | sent_revision, received_file, target_clause, effective_from, precedence | Compare with sent snapshot. Index effects by document and date. Preserve conflicting evidence |
| connection, tool_grant, job, outbox, notification, audit_event | actor, scope, request_id, lease_until, action, recipient, delivered_at | Index ready jobs by available time. Deduplicate deliveries by recipient and event. Restrict audit mutations |

## Initial access foundation

The first migration lives under `db/`. Use PostgreSQL 19.0 and run `psql -X -f db/migrate.sql` as `crossclause_migrator` in the dedicated database. Provision that login with database CREATE permission. Provision a separate `crossclause_app` login with ordinary database access and no membership in the migration role. Supply credentials through the operator's secret configuration. The migration runner uses one transaction and an advisory lock and records successful versions in a private ledger.

Application transactions must derive `crossclause.actor_id` from authenticated server identity and `crossclause.organisation_id` from the requested scope. Use bound values and transaction-local settings. The initial application role can read its own account and one organisation with an active membership. Membership and organisation rows require both context values. The role has no write or migration access. Future management operations need explicit authorisation and grants. An application login is a trusted service credential.

The server adapter acquires one pooled client for each organisation lookup and keeps the actor, organisation and read in the same read-only transaction. It uses parameterised transaction-local settings, rolls back failures and discards a client when rollback fails. An actor-scoped directory function returns only organisations with active memberships for that actor. A separate scoped function creates an isolated organisation and its first owner membership together. Retrying creation with the same identifier and name returns the same organisation to its owner.

Project reads and writes reuse the same transaction scope. Project grants reference both a project and a membership in the same organisation. Row policies keep project reads scoped to owners and active grant holders, and restrict project insertion to owners. A repeated creation with the same project ID, owner and name returns the existing record. Independent projects can share a name.

Company profiles use one append-only history per organisation. An owner submits the displayed base version with a request ID. The organisation and version key serialises concurrent saves and makes earlier details stable. The request ID ties a repeated submission to its original fields and author. Row policies scope profile reads and appends to active owners.

The pilot client directory uses organisation-owned records and a project association with composite foreign keys to both sides. Client names carry no uniqueness constraint. The organisation owner creates records and links. The project row policy limits which associations a colleague can read.

Project folders use an optional parent key in the same project. Creation takes an idempotency identifier. Renames check a folder settings version while keeping its identifier and parent. The application role has permission to update the name and settings version.

A contract references its optional folder through the organisation and project key. The folder placement version is independent of the content revision. A move checks and advances the placement version in a single update.

Contract tags reference the stable contract key in the same project. Project read grants expose the labels. Only the active editor or owner can add and remove them. A repeated label under the project's database collation leaves one association.

The project settings version protects a rename from overwriting a newer name. Only an owner can update the name and settings version. Project identity and foreign keys stay fixed.

Project archive state uses the settings version and an archive timestamp. Ordinary listings and text search select active projects. Existing project grants retain read access to archived material. Content writes require an active project, and the same project grant governs access to saved client copies.

Project invitations store a digest and their project, recipient and issuer. The proposal and revocation path uses the owner's existing organisation scope. Redemption locks the pending invitation while it creates or checks the recipient's membership and adds the explicit project grant. The signup path creates the authentication identity, credential and application account in the same transaction. The database functions do not update a pre-existing credential.

The organisation members directory uses the existing owner scope guard inside a read-only database function. It projects active membership identities, display names, roles and joining dates. It grants no additional access to the membership or account tables.

The owner views project grants through a scoped read function. Revocation locks pending invitations before the matching grant, in the same order used for redemption. It checks the grant's original timestamp at database precision. This lets a repeat request recognise the same revoked grant and protects a grant issued later.

Contract rows and their revisions reference the same project through composite keys. The contract points to an existing revision through a deferred constraint, so the first revision and contract commit together. Saves lock the contract row, check the base revision, append content with authorship and advance the head in one transaction. The application role cannot rewrite revision rows. Request IDs are unique per contract and let an editor safely retry a lost response.

Named snapshots reference an immutable revision of the same contract. Readers with project access can open snapshots, and editors can name a saved revision or restore its content. A restoration appends a revision that records its source and author, using the same head check and request retry semantics as other saves.

Snapshot display labels are separate append-only events. Their composite key admits one event per version under the named snapshot, and a predecessor reference keeps the history sequential. Only an active project editor can append a label. The application role has read and insert grants on the event table. The original snapshot name, revision and export link remain attached to the snapshot itself.

Schedule links carry the agreement and schedule snapshot keys under one project and organisation. A partial unique index admits one active pair. A removal records its actor and time against the original link ID, preserving the row when a new association is created. The application role can set the removal fields without updating the snapshot keys.

An external signing declaration references the named snapshot. A unique predecessor constraint serialises corrections against the declaration an editor saw. Declaration events are append-only and carry the signing date, explanation, author and recording time. The draft history stays independent.

Contract creation from a bundled starter saves the starter ID and version with the first revision in the same transaction. Each draft gets its own clause identifiers and empty bodies. A creation retry matches the original starter reference along with the actor and title.

The first revision stores the selected governing law, or an empty value when the author leaves it open. Normal saves carry it forward. Restoring a snapshot carries forward the selection on the restored revision. Existing revisions retain their stored value.

Drafting question decisions attach to a saved contract revision and, where available, a stable clause in it. The contract's starter version establishes the question catalogue. Owners and editors read and append decisions within the project. Each change points to the decision it replaces, so exact request retries can succeed and concurrent changes cannot overwrite the previous decision.

Workspace search runs parameterised word or phrase queries under the organisation's existing row policies. It reads clause text from saved heads and keeps the permitted note and revision identities in results. [PostgreSQL full text search](https://www.postgresql.org/docs/current/textsearch-controls.html).

Internal clause notes keep their original revision, stable clause identifier, author and note reason. The database checks the selected clause against that revision and applies the project role on every access. The current head determines whether the note appears under current or removed clauses.

Discussion actions append to the note with its full organisation, project and contract scope. A transaction lock orders actions per note. The request ID binds each result to the original payload and actor. A repeated state transition keeps its original outcome, and only replies and actual transitions appear in the discussion history.

The internal reply inbox uses existing discussion rows. A view runs with the caller's role and returns replies to their own notes under the existing project policies. Read receipts reference the reply and recipient. Receipt policies require the same eligible reply for reads and changes. The notification feed has one entry per qualifying discussion action.

The review-request inbox uses a [security-invoker view](https://www.postgresql.org/docs/19/sql-createview.html) over authorised pending requests. Only an eligible owner or reviewer of the active project can see an entry, and the submitter is excluded. Read receipts are scoped to the recipient and request and their row policy repeats the eligibility check. Decisions remove the active inbox entry while retaining the review record. The receipt rule reads the same visible requests through `visible_review_notifications()`. That function runs with the caller's role and grants no access of its own. PostgreSQL plans it separately, which keeps inbox queries quick to plan.

Preservation holds append attributed events for the owning organisation’s project. A foreign key to the preceding version and a unique request identifier serialise conflicting writes and preserve retry results. The application role can read and append under owner row policies. Archive and restore leave these events intact.

Project access audit events are attached to invitation and grant changes by database triggers. The transaction's authenticated account supplies authorship. The application database role can read the project's events for an active owner of that organisation. It has no write privileges on the event table.

Letterhead versions store optional footer text with the other presentation settings. Applying a version copies the settings into the contract revision, so changing the organisation’s letterhead cannot change a saved client copy.

Document exports append Word, PDF and Markdown report preparation events under row security. Saved-revision PDF preparations can omit the snapshot. See the [audit requirement](requirements/operations.md#ops-003) for the captured fields and export behaviour. The application role can append specific fields and has no grants to rewrite history.

Run `bash scripts/test-postgres.sh` to apply the migration concurrently and replay it in a disposable, network-isolated PostgreSQL instance. The pinned image uses the current supported PostgreSQL release on Debian Trixie. The two-company fixture tests positive reads, scoped membership, missing context, transaction reset, revoked membership and role separation. After installing the application dependencies, pass `--with-adapter` to exercise the Node.js pool against the same fixture. After `pnpm build`, pass `--with-http` to add a test of the production HTTP routes in the isolated container network. The test uses synthetic accounts and no production volumes.

## Authentication and first owner

Migration 2 creates a separate authentication schema for the pinned Better Auth release. The authentication login `crossclause_auth_app` has CRUD access only to that schema. The application login uses the existing organisation policies and has no access to credentials, second-factor secrets or authentication sessions. The operator runs the first-owner command with the migrator connection, which creates the login credential, linked account, isolated organisation and owner membership in one transaction. A private singleton row prevents repeat provisioning and rolls back if any insert fails.

Authenticated organisation reads require an active session with its own confirmed second factor and a business account linked to the session identity. A migration that adds the session marker requires existing sessions to sign in again. Direct calls never accept the actor identifier from the caller. Cookie-based writes require the configured origin. Attempt budgets are stored in PostgreSQL for each authentication endpoint. A [keyed digest](requirements/operations.md#ops-002) of the submitted email address, or of the account behind the session or pending challenge, selects the budget. The stored key contains no email address or account identifier. Session payloads and bearer tokens remain server-side. Reading a session never extends it. A same-origin `POST /api/session` sent on typing or pointer use extends the stored expiry and the cookie to eight hours, at most once every ten minutes.

## Physical slice for a revision

The following illustrative SQL shows the required key shape. The project and document parent tables must exist first. Application migrations must also install policies, grants, deferred tree validation and retention handling.

```sql
CREATE TABLE revision (
  organisation_id uuid NOT NULL,
  project_id uuid NOT NULL,
  document_id uuid NOT NULL,
  revision_id uuid NOT NULL,
  revision_no bigint NOT NULL CHECK (revision_no > 0),
  head_seq bigint NOT NULL CHECK (head_seq >= 0),
  manifest jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organisation_id, project_id, document_id, revision_id),
  UNIQUE (organisation_id, project_id, document_id, revision_no),
  FOREIGN KEY (organisation_id, project_id, document_id)
    REFERENCES document (organisation_id, project_id, document_id)
);
CREATE TABLE clause_version (
  organisation_id uuid NOT NULL,
  project_id uuid NOT NULL,
  document_id uuid NOT NULL,
  revision_id uuid NOT NULL,
  clause_id uuid NOT NULL,
  parent_id uuid,
  position integer NOT NULL CHECK (position >= 0),
  body jsonb NOT NULL,
  search_text tsvector NOT NULL,
  PRIMARY KEY (organisation_id, project_id, document_id, revision_id, clause_id),
  FOREIGN KEY (organisation_id, project_id, document_id, revision_id)
    REFERENCES revision,
  FOREIGN KEY (organisation_id, project_id, document_id, revision_id, parent_id)
    REFERENCES clause_version DEFERRABLE INITIALLY DEFERRED,
  UNIQUE NULLS NOT DISTINCT
    (organisation_id, project_id, document_id, revision_id, parent_id, position),
  CHECK (parent_id IS DISTINCT FROM clause_id)
);
CREATE INDEX clause_search ON clause_version USING gin (search_text);
```

## Transaction boundaries

- **Write.** Resolve the authenticated actor and set transaction-local context. Lock the draft head. Return the original result for an identical operation ID and payload digest. Reject changed payloads under the same ID. Validate the base sequence, transform safe concurrent changes, append events, update the head and enqueue outbox rows in one commit.
- **Freeze.** Lock the head long enough to pin the sequence and all input versions. Materialise the immutable revision and references consistently. Publish only after validation. If materialisation runs asynchronously, mark the revision pending until the full manifest is ready. Review, approval and export refuse pending or conflicted input.
- **Search.** Resolve project grants before ranking, snippets, counts or suggestion generation. Index current revisions separately from archival versions. Scope cache keys by organisation, project, effective permissions and policy version. Evaluate each authorised organisation separately.
- **Transfers.** Exchange grants permit a controlled service to read an authorised source and create an independent target after field preview. Do not create a foreign key that grants target users access to protected source rows. Maintain restricted provenance and local target identifiers.
- **Spend.** Reserve funds under a row lock before dispatch. Settle reported usage idempotently and retain uncertain charges for reconciliation. Never repeat an ambiguous provider call solely because a lease expired.

## Migration and recovery tests

Apply schema, constraints and deny-by-default policies together. Test missing context, reader writes, a cross-organisation FK, revoked access, pooled connection reuse, concurrent duplicate writes, out-of-order replay and simultaneous reservations. Migrate by adding compatible structures, backfilling in batches and reconciling counts and hashes before switching reads. Defer destructive removal until a tested restore and rollback window exist. Rebuild search projections and replay the deletion register before reopening restored data. Record results under [OPS-004](requirements/operations.md#ops-004).
