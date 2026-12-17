-- SPDX-License-Identifier: AGPL-3.0-only
CREATE TABLE crossclause.snapshot_signing_declaration (
  organisation_id uuid NOT NULL,
  project_id uuid NOT NULL,
  contract_id uuid NOT NULL,
  snapshot_id uuid NOT NULL,
  declaration_id uuid NOT NULL,
  corrects_id uuid,
  position bigint GENERATED ALWAYS AS IDENTITY,
  signed_on date NOT NULL CHECK (signed_on >= DATE '0001-01-01' AND signed_on <= DATE '9999-12-31'),
  explanation text NOT NULL CHECK (char_length(btrim(explanation)) BETWEEN 1 AND 10000),
  declared_by uuid NOT NULL,
  author_name text NOT NULL CHECK (char_length(btrim(author_name)) BETWEEN 1 AND 160),
  declared_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (declaration_id <> corrects_id),
  PRIMARY KEY (organisation_id, project_id, contract_id, snapshot_id, declaration_id),
  UNIQUE NULLS NOT DISTINCT (organisation_id, project_id, contract_id, snapshot_id, corrects_id),
  FOREIGN KEY (organisation_id, project_id, contract_id, snapshot_id) REFERENCES crossclause.contract_snapshot,
  FOREIGN KEY (organisation_id, project_id, contract_id, snapshot_id, corrects_id)
    REFERENCES crossclause.snapshot_signing_declaration,
  FOREIGN KEY (organisation_id, declared_by) REFERENCES crossclause.membership
);

ALTER TABLE crossclause.snapshot_signing_declaration ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.snapshot_signing_declaration FORCE ROW LEVEL SECURITY;

CREATE POLICY snapshot_signing_read_in_project ON crossclause.snapshot_signing_declaration FOR SELECT TO crossclause_app
  USING (EXISTS (
    SELECT FROM crossclause.contract_snapshot AS snapshot
    WHERE (snapshot.organisation_id, snapshot.project_id, snapshot.contract_id, snapshot.snapshot_id) =
      (snapshot_signing_declaration.organisation_id, snapshot_signing_declaration.project_id,
        snapshot_signing_declaration.contract_id, snapshot_signing_declaration.snapshot_id)
  ));

CREATE POLICY snapshot_signing_write_editor ON crossclause.snapshot_signing_declaration FOR INSERT TO crossclause_app
  WITH CHECK (
    crossclause.can_edit_project(organisation_id, project_id)
    AND declared_by = nullif(current_setting('crossclause.actor_id', true), '')::uuid
    AND author_name = (SELECT actor.display_name FROM crossclause.account AS actor
      WHERE actor.account_id = snapshot_signing_declaration.declared_by)
  );
GRANT SELECT ON crossclause.snapshot_signing_declaration TO crossclause_app;
GRANT INSERT (organisation_id, project_id, contract_id, snapshot_id, declaration_id, corrects_id,
  signed_on, explanation, declared_by, author_name) ON crossclause.snapshot_signing_declaration TO crossclause_app;
