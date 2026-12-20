-- SPDX-License-Identifier: AGPL-3.0-only
ALTER TABLE crossclause.integrity_finding_assignment
  ADD COLUMN notification_id uuid NOT NULL DEFAULT gen_random_uuid(),
  ADD UNIQUE (organisation_id, project_id, contract_id, notification_id);

CREATE VIEW crossclause.integrity_assignment_notification
  WITH (security_invoker = true, security_barrier = true) AS
SELECT assignment.organisation_id, assignment.project_id, assignment.contract_id, snapshot.snapshot_id,
  assignment.notification_id, assignment.assignee_id AS recipient_id, assignment.author_name AS author,
  assignment.rules_version, assignment.finding, assignment.recorded_at AS occurred_at, 'finding-assignment'::text AS event_type
FROM crossclause.integrity_finding_assignment AS assignment
LEFT JOIN crossclause.integrity_finding_assignment AS previous
  ON (previous.organisation_id, previous.project_id, previous.contract_id, previous.revision, previous.rules_version, previous.finding, previous.assignment_id)
    = (assignment.organisation_id, assignment.project_id, assignment.contract_id, assignment.revision, assignment.rules_version,
      assignment.finding, assignment.replaces_id)
JOIN LATERAL (
  SELECT snapshot_id FROM crossclause.contract_snapshot AS named
  WHERE (named.organisation_id, named.project_id, named.contract_id, named.revision)
    = (assignment.organisation_id, assignment.project_id, assignment.contract_id, assignment.revision)
  ORDER BY named_at, snapshot_id LIMIT 1
) AS snapshot ON TRUE
WHERE assignment.organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
  AND assignment.assignee_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
  AND assignment.assignee_id <> assignment.recorded_by
  AND previous.assignee_id IS DISTINCT FROM assignment.assignee_id
  AND crossclause.project_is_active(assignment.organisation_id, assignment.project_id)
  AND crossclause.can_discuss_contract(assignment.organisation_id, assignment.project_id, assignment.contract_id)
  AND NOT EXISTS (
    SELECT FROM crossclause.integrity_finding_assignment AS later
    WHERE (later.organisation_id, later.project_id, later.contract_id, later.revision, later.rules_version, later.finding)
      = (assignment.organisation_id, assignment.project_id, assignment.contract_id, assignment.revision,
        assignment.rules_version, assignment.finding)
      AND later.position > assignment.position AND later.assignee_id IS DISTINCT FROM assignment.assignee_id
  );

GRANT SELECT ON crossclause.integrity_assignment_notification TO crossclause_app;

CREATE TABLE crossclause.integrity_assignment_receipt (
  organisation_id uuid NOT NULL,
  project_id uuid NOT NULL,
  contract_id uuid NOT NULL,
  notification_id uuid NOT NULL,
  recipient_id uuid NOT NULL,
  read_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organisation_id, project_id, contract_id, notification_id, recipient_id),
  FOREIGN KEY (organisation_id, project_id, contract_id, notification_id)
    REFERENCES crossclause.integrity_finding_assignment (organisation_id, project_id, contract_id, notification_id)
    ON DELETE CASCADE,
  FOREIGN KEY (organisation_id, recipient_id) REFERENCES crossclause.membership
);

ALTER TABLE crossclause.integrity_assignment_receipt ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.integrity_assignment_receipt FORCE ROW LEVEL SECURITY;

CREATE POLICY integrity_assignment_receipt_recipient ON crossclause.integrity_assignment_receipt FOR ALL TO crossclause_app
  USING (EXISTS (
    SELECT FROM crossclause.integrity_assignment_notification AS visible
    WHERE (visible.organisation_id, visible.project_id, visible.contract_id, visible.notification_id, visible.recipient_id)
      = (integrity_assignment_receipt.organisation_id, integrity_assignment_receipt.project_id, integrity_assignment_receipt.contract_id,
         integrity_assignment_receipt.notification_id, integrity_assignment_receipt.recipient_id)
  ));

GRANT SELECT, DELETE ON crossclause.integrity_assignment_receipt TO crossclause_app;
GRANT INSERT (organisation_id, project_id, contract_id, notification_id, recipient_id)
  ON crossclause.integrity_assignment_receipt TO crossclause_app;

\set project_purge_schema crossclause
\ir ../purge-project-data.sql
\unset project_purge_schema
