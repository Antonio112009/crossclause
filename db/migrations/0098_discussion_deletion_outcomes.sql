-- SPDX-License-Identifier: AGPL-3.0-only
CREATE TABLE crossclause.discussion_deletion_outcome (
  organisation_id uuid NOT NULL,
  project_id uuid NOT NULL,
  request_id uuid NOT NULL,
  decision text NOT NULL CHECK (decision IN ('completed', 'cancelled')),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organisation_id, project_id, request_id),
  FOREIGN KEY (organisation_id, project_id, request_id) REFERENCES crossclause.discussion_deletion_request
);
