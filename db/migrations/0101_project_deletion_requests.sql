-- SPDX-License-Identifier: AGPL-3.0-only
CREATE VIEW crossclause.project_retention_inventory
  WITH (security_invoker = true, security_barrier = true) AS
SELECT project.organisation_id, project.project_id, project.name, project.settings_version, project.archived_at,
  (SELECT count(*)::text FROM crossclause.contract
    WHERE (organisation_id, project_id) = (project.organisation_id, project.project_id)) AS contracts,
  (SELECT count(*)::text FROM crossclause.contract_revision
    WHERE (organisation_id, project_id) = (project.organisation_id, project.project_id)) AS revisions,
  (SELECT count(*)::text FROM crossclause.contract_snapshot
    WHERE (organisation_id, project_id) = (project.organisation_id, project.project_id)) AS snapshots,
  (SELECT count(*)::text FROM crossclause.clause_note
    WHERE (organisation_id, project_id) = (project.organisation_id, project.project_id)) AS notes,
  (SELECT count(*)::text FROM crossclause.integrity_run
    WHERE (organisation_id, project_id) = (project.organisation_id, project.project_id)) AS checks
FROM crossclause.project
WHERE project.organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
  AND EXISTS (
    SELECT FROM crossclause.membership AS owner
    WHERE owner.organisation_id = project.organisation_id
      AND owner.account_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
      AND owner.permission_role = 'owner' AND owner.revoked_at IS NULL
  );

CREATE VIEW crossclause.project_deletion_review
  WITH (security_invoker = true, security_barrier = true) AS
SELECT project.organisation_id, project.project_id, project.name, project.settings_version, project.archived_at,
  coalesce(hold.active, false) AS held,
  policy.version AS policy_version, coalesce(hold.version, 0) AS hold_version,
  CASE WHEN hold.active IS NOT TRUE THEN project.archived_at + policy.archive_days * interval '24 hours' END AS review_at,
  jsonb_build_object(
    'contracts', project.contracts, 'revisions', project.revisions, 'snapshots', project.snapshots,
    'notes', project.notes, 'checks', project.checks,
    'indexedClauses', (SELECT count(*)::text FROM crossclause.contract_clause_search AS indexed
      JOIN crossclause.contract AS contract
        ON (contract.organisation_id, contract.project_id, contract.contract_id, contract.head_revision)
         = (indexed.organisation_id, indexed.project_id, indexed.contract_id, indexed.revision)
      WHERE (indexed.organisation_id, indexed.project_id) = (project.organisation_id, project.project_id)),
    'exportEvents', (SELECT count(*)::text FROM crossclause.document_export_event
      WHERE (organisation_id, project_id) = (project.organisation_id, project.project_id)),
    'usedTemplateVersions', (SELECT count(DISTINCT (project_template_id, project_template_version))::text
      FROM crossclause.contract WHERE (organisation_id, project_id) = (project.organisation_id, project.project_id)
        AND project_template_id IS NOT NULL),
    'linkedClients', (SELECT count(*)::text FROM crossclause.project_client
      WHERE (organisation_id, project_id) = (project.organisation_id, project.project_id)),
    'pinnedLetterheadVersions', (SELECT count(DISTINCT (letterhead->>'id', letterhead->>'version'))::text
      FROM crossclause.contract_revision WHERE (organisation_id, project_id) = (project.organisation_id, project.project_id)
        AND letterhead IS NOT NULL),
    'pinnedLogos', (SELECT count(DISTINCT letterhead->>'logoSha256')::text
      FROM crossclause.contract_revision WHERE (organisation_id, project_id) = (project.organisation_id, project.project_id)
        AND letterhead IS NOT NULL)
  ) AS inventory
FROM crossclause.project_retention_inventory AS project
LEFT JOIN LATERAL (
  SELECT version, archive_days FROM crossclause.project_retention_event AS event
  WHERE (event.organisation_id, event.project_id) = (project.organisation_id, project.project_id)
  ORDER BY version DESC LIMIT 1
) AS policy ON true
LEFT JOIN LATERAL (
  SELECT version, active FROM crossclause.project_preservation_hold_event AS event
  WHERE (event.organisation_id, event.project_id) = (project.organisation_id, project.project_id)
  ORDER BY version DESC LIMIT 1
) AS hold ON true;

GRANT SELECT ON crossclause.project_retention_inventory, crossclause.project_deletion_review TO crossclause_app;

-- Keep the scope after the source project is removed.
CREATE TABLE crossclause.project_deletion_request (
  organisation_id uuid NOT NULL,
  project_id uuid NOT NULL,
  settings_version integer NOT NULL CHECK (settings_version > 0),
  archived_at timestamptz NOT NULL,
  policy_version integer NOT NULL CHECK (policy_version > 0),
  hold_version integer NOT NULL CHECK (hold_version >= 0),
  inventory jsonb NOT NULL,
  request_id uuid NOT NULL,
  recorded_by uuid NOT NULL,
  author_name text NOT NULL CHECK (char_length(btrim(author_name)) BETWEEN 1 AND 160),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organisation_id, project_id, request_id),
  UNIQUE (organisation_id, project_id, settings_version, archived_at, policy_version, hold_version, inventory)
);

ALTER TABLE crossclause.project_deletion_request ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.project_deletion_request FORCE ROW LEVEL SECURITY;

CREATE POLICY project_deletion_request_read_owner ON crossclause.project_deletion_request FOR SELECT TO crossclause_app
  USING (organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid AND EXISTS (
    SELECT FROM crossclause.membership AS owner
    WHERE owner.organisation_id = project_deletion_request.organisation_id
      AND owner.account_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
      AND owner.permission_role = 'owner' AND owner.revoked_at IS NULL
  ));

CREATE POLICY project_deletion_request_append_owner ON crossclause.project_deletion_request FOR INSERT TO crossclause_app
  WITH CHECK (
    recorded_by = nullif(current_setting('crossclause.actor_id', true), '')::uuid
    AND author_name = (SELECT actor.display_name FROM crossclause.account AS actor WHERE actor.account_id = recorded_by)
    AND EXISTS (
      SELECT FROM crossclause.project_deletion_review AS review
      WHERE (review.organisation_id, review.project_id, review.settings_version, review.archived_at,
             review.policy_version, review.hold_version, review.inventory)
          = (project_deletion_request.organisation_id, project_deletion_request.project_id,
             project_deletion_request.settings_version, project_deletion_request.archived_at,
             project_deletion_request.policy_version, project_deletion_request.hold_version,
             project_deletion_request.inventory)
        AND review.review_at <= statement_timestamp()
    )
  );

GRANT SELECT ON crossclause.project_deletion_request TO crossclause_app;
GRANT INSERT (organisation_id, project_id, settings_version, archived_at, policy_version, hold_version,
  inventory, request_id, recorded_by, author_name) ON crossclause.project_deletion_request TO crossclause_app;
