-- SPDX-License-Identifier: AGPL-3.0-only
\set project_purge_schema crossclause
\ir ../purge-project-data.sql
\unset project_purge_schema

CREATE INDEX project_deletion_operation_completed_history
  ON crossclause.project_deletion_operation (organisation_id, decided_at DESC, operation_id DESC)
  WHERE decision = 'completed';

CREATE POLICY project_deletion_operation_read_owner ON crossclause.project_deletion_operation FOR SELECT TO crossclause_app
  USING (decision = 'completed' AND EXISTS (
    SELECT FROM crossclause.project_deletion_request AS request
    WHERE (request.organisation_id, request.project_id, request.request_id) =
          (project_deletion_operation.organisation_id, project_deletion_operation.project_id, project_deletion_operation.request_id)
  ));
GRANT SELECT ON crossclause.project_deletion_operation TO crossclause_app;

CREATE TABLE crossclause.project_backup_expiry_report (
  organisation_id uuid NOT NULL,
  project_id uuid NOT NULL,
  request_id uuid NOT NULL,
  inspected_at timestamptz NOT NULL CHECK (isfinite(inspected_at)),
  state text NOT NULL CHECK (state IN ('dated', 'none', 'unknown')),
  affected_archives integer NOT NULL CHECK (affected_archives >= 0),
  unknown_archives integer NOT NULL CHECK (unknown_archives >= 0),
  inventory_changed boolean NOT NULL,
  last_expiry_at timestamptz,
  PRIMARY KEY (organisation_id, project_id, request_id),
  FOREIGN KEY (organisation_id, project_id, request_id) REFERENCES crossclause.project_deletion_operation,
  CHECK (CASE state
    WHEN 'dated' THEN affected_archives > 0 AND unknown_archives = 0 AND NOT inventory_changed AND
      last_expiry_at IS NOT NULL AND isfinite(last_expiry_at)
    WHEN 'none' THEN affected_archives = 0 AND unknown_archives = 0 AND NOT inventory_changed AND last_expiry_at IS NULL
    WHEN 'unknown' THEN (unknown_archives > 0 OR inventory_changed) AND last_expiry_at IS NULL
  END)
);

ALTER TABLE crossclause.project_backup_expiry_report ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.project_backup_expiry_report FORCE ROW LEVEL SECURITY;

CREATE POLICY project_backup_expiry_report_read_owner ON crossclause.project_backup_expiry_report FOR SELECT TO crossclause_app
  USING (EXISTS (
    SELECT FROM crossclause.project_deletion_operation AS operation
    WHERE (operation.organisation_id, operation.project_id, operation.request_id) =
          (project_backup_expiry_report.organisation_id, project_backup_expiry_report.project_id, project_backup_expiry_report.request_id)
  ));
GRANT SELECT ON crossclause.project_backup_expiry_report TO crossclause_app;
