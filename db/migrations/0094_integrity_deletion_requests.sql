-- SPDX-License-Identifier: AGPL-3.0-only
CREATE VIEW crossclause.integrity_deletion_candidate
  WITH (security_invoker = true, security_barrier = true) AS
SELECT run.organisation_id, run.project_id, run.contract_id, run.run_id, run.snapshot_id, run.revision,
  run.updated_at AS completed_at, policy.version AS policy_version, coalesce(hold.version, 0) AS hold_version
FROM crossclause.integrity_run AS run
JOIN LATERAL (
  SELECT version, check_days FROM crossclause.project_retention_event AS event
  WHERE event.organisation_id = run.organisation_id AND event.project_id = run.project_id
  ORDER BY version DESC LIMIT 1
) AS policy ON true
LEFT JOIN LATERAL (
  SELECT version, active FROM crossclause.project_preservation_hold_event AS event
  WHERE event.organisation_id = run.organisation_id AND event.project_id = run.project_id
  ORDER BY version DESC LIMIT 1
) AS hold ON true
WHERE run.organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
  AND run.status = 'completed' AND hold.active IS NOT TRUE
  AND run.updated_at <= statement_timestamp() - policy.check_days * interval '24 hours'
  AND EXISTS (
    SELECT FROM crossclause.membership AS owner
    WHERE owner.organisation_id = run.organisation_id
      AND owner.account_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
      AND owner.permission_role = 'owner' AND owner.revoked_at IS NULL
  );

GRANT SELECT ON crossclause.integrity_deletion_candidate TO crossclause_app;

-- Retain the identifiers in the audit record after the source run is removed.
CREATE TABLE crossclause.integrity_deletion_request (
  organisation_id uuid NOT NULL,
  project_id uuid NOT NULL,
  contract_id uuid NOT NULL,
  run_id uuid NOT NULL,
  snapshot_id uuid NOT NULL,
  revision integer NOT NULL CHECK (revision > 0),
  completed_at timestamptz NOT NULL,
  policy_version integer NOT NULL CHECK (policy_version > 0),
  hold_version integer NOT NULL CHECK (hold_version >= 0 AND hold_version % 2 = 0),
  request_id uuid NOT NULL,
  recorded_by uuid NOT NULL,
  author_name text NOT NULL CHECK (char_length(btrim(author_name)) BETWEEN 1 AND 160),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organisation_id, project_id, request_id),
  UNIQUE (organisation_id, project_id, contract_id, run_id, policy_version, hold_version)
);

ALTER TABLE crossclause.integrity_deletion_request ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.integrity_deletion_request FORCE ROW LEVEL SECURITY;

CREATE POLICY integrity_deletion_request_read_owner ON crossclause.integrity_deletion_request FOR SELECT TO crossclause_app
  USING (organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid AND EXISTS (
    SELECT FROM crossclause.membership AS owner
    WHERE owner.organisation_id = integrity_deletion_request.organisation_id
      AND owner.account_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
      AND owner.permission_role = 'owner' AND owner.revoked_at IS NULL
  ));

CREATE POLICY integrity_deletion_request_append_owner ON crossclause.integrity_deletion_request FOR INSERT TO crossclause_app
  WITH CHECK (
    recorded_by = nullif(current_setting('crossclause.actor_id', true), '')::uuid
    AND author_name = (SELECT actor.display_name FROM crossclause.account AS actor WHERE actor.account_id = recorded_by)
    AND EXISTS (
      SELECT FROM crossclause.integrity_deletion_candidate AS candidate
      WHERE (candidate.organisation_id, candidate.project_id, candidate.contract_id, candidate.run_id,
             candidate.snapshot_id, candidate.revision, candidate.completed_at, candidate.policy_version, candidate.hold_version)
          = (integrity_deletion_request.organisation_id, integrity_deletion_request.project_id,
             integrity_deletion_request.contract_id, integrity_deletion_request.run_id, integrity_deletion_request.snapshot_id,
             integrity_deletion_request.revision, integrity_deletion_request.completed_at,
             integrity_deletion_request.policy_version, integrity_deletion_request.hold_version)
    )
  );

GRANT SELECT ON crossclause.integrity_deletion_request TO crossclause_app;
GRANT INSERT (organisation_id, project_id, contract_id, run_id, snapshot_id, revision, completed_at, policy_version,
  hold_version, request_id, recorded_by, author_name) ON crossclause.integrity_deletion_request TO crossclause_app;
