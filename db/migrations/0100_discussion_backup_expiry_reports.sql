-- SPDX-License-Identifier: AGPL-3.0-only
CREATE INDEX discussion_deletion_outcome_completed_review
  ON crossclause.discussion_deletion_outcome (organisation_id, project_id, recorded_at DESC, request_id DESC)
  WHERE decision = 'completed';

ALTER TABLE crossclause.discussion_deletion_outcome ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.discussion_deletion_outcome FORCE ROW LEVEL SECURITY;

CREATE POLICY discussion_deletion_outcome_read_owner ON crossclause.discussion_deletion_outcome FOR SELECT TO crossclause_app
  USING (decision = 'completed' AND EXISTS (
    SELECT FROM crossclause.discussion_deletion_request AS request
    WHERE (request.organisation_id, request.project_id, request.request_id) =
          (discussion_deletion_outcome.organisation_id, discussion_deletion_outcome.project_id, discussion_deletion_outcome.request_id)
  ));
GRANT SELECT ON crossclause.discussion_deletion_outcome TO crossclause_app;

CREATE TABLE crossclause.discussion_backup_expiry_report (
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
  FOREIGN KEY (organisation_id, project_id, request_id) REFERENCES crossclause.discussion_deletion_outcome,
  CHECK (CASE state
    WHEN 'dated' THEN affected_archives > 0 AND unknown_archives = 0 AND NOT inventory_changed AND
      last_expiry_at IS NOT NULL AND isfinite(last_expiry_at)
    WHEN 'none' THEN affected_archives = 0 AND unknown_archives = 0 AND NOT inventory_changed AND last_expiry_at IS NULL
    WHEN 'unknown' THEN (unknown_archives > 0 OR inventory_changed) AND last_expiry_at IS NULL
  END)
);

ALTER TABLE crossclause.discussion_backup_expiry_report ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.discussion_backup_expiry_report FORCE ROW LEVEL SECURITY;

CREATE POLICY discussion_backup_expiry_read_owner ON crossclause.discussion_backup_expiry_report FOR SELECT TO crossclause_app
  USING (EXISTS (
    SELECT FROM crossclause.discussion_deletion_outcome AS outcome
    WHERE (outcome.organisation_id, outcome.project_id, outcome.request_id) =
          (discussion_backup_expiry_report.organisation_id, discussion_backup_expiry_report.project_id, discussion_backup_expiry_report.request_id)
  ));
GRANT SELECT ON crossclause.discussion_backup_expiry_report TO crossclause_app;
