-- SPDX-License-Identifier: AGPL-3.0-only
ALTER TABLE crossclause.contract_revision
  ADD COLUMN restored_from integer,
  ADD CONSTRAINT contract_revision_restored_from_earlier
    CHECK (restored_from > 0 AND restored_from < revision),
  ADD CONSTRAINT contract_revision_restored_from_fk
    FOREIGN KEY (organisation_id, project_id, contract_id, restored_from) REFERENCES crossclause.contract_revision;

GRANT INSERT (restored_from) ON crossclause.contract_revision TO crossclause_app;

CREATE TABLE crossclause.contract_snapshot (
  organisation_id uuid NOT NULL,
  project_id uuid NOT NULL,
  contract_id uuid NOT NULL,
  snapshot_id uuid NOT NULL,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  revision integer NOT NULL,
  named_by uuid NOT NULL,
  named_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organisation_id, project_id, contract_id, snapshot_id),
  FOREIGN KEY (organisation_id, project_id, contract_id, revision) REFERENCES crossclause.contract_revision,
  FOREIGN KEY (organisation_id, named_by) REFERENCES crossclause.membership
);

ALTER TABLE crossclause.contract_snapshot ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.contract_snapshot FORCE ROW LEVEL SECURITY;

CREATE POLICY snapshot_read_in_project ON crossclause.contract_snapshot FOR SELECT TO crossclause_app
  USING (EXISTS (
    SELECT FROM crossclause.contract_revision AS revision
    WHERE (revision.organisation_id, revision.project_id, revision.contract_id, revision.revision)
      = (contract_snapshot.organisation_id, contract_snapshot.project_id, contract_snapshot.contract_id, contract_snapshot.revision)
  ));

CREATE POLICY snapshot_name_editor ON crossclause.contract_snapshot FOR INSERT TO crossclause_app
  WITH CHECK (
    named_by = nullif(current_setting('crossclause.actor_id', true), '')::uuid
    AND crossclause.can_edit_project(organisation_id, project_id)
  );

GRANT SELECT ON crossclause.contract_snapshot TO crossclause_app;
GRANT INSERT (organisation_id, project_id, contract_id, snapshot_id, name, revision, named_by)
  ON crossclause.contract_snapshot TO crossclause_app;
