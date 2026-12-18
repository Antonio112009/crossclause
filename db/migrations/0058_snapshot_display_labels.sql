-- SPDX-License-Identifier: AGPL-3.0-only
CREATE TABLE crossclause.snapshot_display_label (
  organisation_id uuid NOT NULL,
  project_id uuid NOT NULL,
  contract_id uuid NOT NULL,
  snapshot_id uuid NOT NULL,
  version integer NOT NULL CHECK (version > 0),
  previous_version integer GENERATED ALWAYS AS (nullif(version - 1, 0)) STORED,
  request_id uuid NOT NULL,
  label text NOT NULL CHECK (char_length(btrim(label)) BETWEEN 1 AND 80),
  recorded_by uuid NOT NULL,
  author_name text NOT NULL CHECK (char_length(btrim(author_name)) BETWEEN 1 AND 160),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organisation_id, project_id, contract_id, snapshot_id, version),
  UNIQUE (organisation_id, project_id, contract_id, snapshot_id, request_id),
  FOREIGN KEY (organisation_id, project_id, contract_id, snapshot_id) REFERENCES crossclause.contract_snapshot,
  FOREIGN KEY (organisation_id, project_id, contract_id, snapshot_id, previous_version)
    REFERENCES crossclause.snapshot_display_label,
  FOREIGN KEY (organisation_id, recorded_by) REFERENCES crossclause.membership
);

ALTER TABLE crossclause.snapshot_display_label ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.snapshot_display_label FORCE ROW LEVEL SECURITY;

CREATE POLICY snapshot_display_label_read ON crossclause.snapshot_display_label FOR SELECT TO crossclause_app
  USING (EXISTS (
    SELECT FROM crossclause.contract_snapshot AS snapshot
    WHERE (snapshot.organisation_id, snapshot.project_id, snapshot.contract_id, snapshot.snapshot_id) =
      (snapshot_display_label.organisation_id, snapshot_display_label.project_id,
        snapshot_display_label.contract_id, snapshot_display_label.snapshot_id)
  ));

CREATE POLICY snapshot_display_label_append ON crossclause.snapshot_display_label FOR INSERT TO crossclause_app
  WITH CHECK (
    crossclause.can_edit_project(organisation_id, project_id)
    AND recorded_by = nullif(current_setting('crossclause.actor_id', true), '')::uuid
    AND author_name = (SELECT actor.display_name FROM crossclause.account AS actor
      WHERE actor.account_id = snapshot_display_label.recorded_by)
  );

GRANT SELECT ON crossclause.snapshot_display_label TO crossclause_app;
GRANT INSERT (organisation_id, project_id, contract_id, snapshot_id, version, request_id, label, recorded_by, author_name)
  ON crossclause.snapshot_display_label TO crossclause_app;
