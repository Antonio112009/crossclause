-- SPDX-License-Identifier: AGPL-3.0-only
CREATE TABLE crossclause.contract_tag (
  organisation_id uuid NOT NULL,
  project_id uuid NOT NULL,
  contract_id uuid NOT NULL,
  label text NOT NULL CHECK (label = btrim(label) AND char_length(label) BETWEEN 1 AND 40),
  FOREIGN KEY (organisation_id, project_id, contract_id) REFERENCES crossclause.contract ON DELETE CASCADE
);

CREATE UNIQUE INDEX contract_tag_label ON crossclause.contract_tag
  (organisation_id, project_id, contract_id, lower(label));
ALTER TABLE crossclause.contract_tag ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.contract_tag FORCE ROW LEVEL SECURITY;

CREATE POLICY contract_tag_read ON crossclause.contract_tag FOR SELECT TO crossclause_app
  USING (
    organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
    AND EXISTS (
      SELECT FROM crossclause.contract AS visible
      WHERE (visible.organisation_id, visible.project_id, visible.contract_id)
        = (contract_tag.organisation_id, contract_tag.project_id, contract_tag.contract_id)
    )
  );
CREATE POLICY contract_tag_add ON crossclause.contract_tag FOR INSERT TO crossclause_app
  WITH CHECK (
    organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
    AND crossclause.can_edit_project(organisation_id, project_id)
  );
CREATE POLICY contract_tag_remove ON crossclause.contract_tag FOR DELETE TO crossclause_app
  USING (
    organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
    AND crossclause.can_edit_project(organisation_id, project_id)
  );

GRANT SELECT, DELETE ON crossclause.contract_tag TO crossclause_app;
GRANT INSERT (organisation_id, project_id, contract_id, label) ON crossclause.contract_tag TO crossclause_app;
