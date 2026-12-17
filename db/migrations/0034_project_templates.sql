-- SPDX-License-Identifier: AGPL-3.0-only
CREATE TABLE crossclause.project_template (
  organisation_id uuid NOT NULL,
  project_id uuid NOT NULL,
  template_id uuid NOT NULL,
  version integer NOT NULL CHECK (version > 0),
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),
  purpose text NOT NULL CHECK (char_length(purpose) <= 500),
  headings text[] NOT NULL CHECK (
    cardinality(headings) BETWEEN 1 AND 40 AND array_position(headings, NULL) IS NULL
    AND array_position(headings, '') IS NULL AND char_length(array_to_string(headings, '')) <= 3840
  ),
  created_by uuid NOT NULL,
  PRIMARY KEY (organisation_id, project_id, template_id, version),
  FOREIGN KEY (organisation_id, project_id) REFERENCES crossclause.project,
  FOREIGN KEY (organisation_id, created_by) REFERENCES crossclause.membership
);

ALTER TABLE crossclause.project_template ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.project_template FORCE ROW LEVEL SECURITY;

CREATE POLICY project_template_read_editor ON crossclause.project_template FOR SELECT TO crossclause_app
  USING (crossclause.can_edit_project(organisation_id, project_id));

CREATE POLICY project_template_create_editor ON crossclause.project_template FOR INSERT TO crossclause_app
  WITH CHECK (
    created_by = nullif(current_setting('crossclause.actor_id', true), '')::uuid
    AND version = 1 AND crossclause.can_edit_project(organisation_id, project_id)
  );

GRANT SELECT ON crossclause.project_template TO crossclause_app;
GRANT INSERT (organisation_id, project_id, template_id, version, name, purpose, headings, created_by)
  ON crossclause.project_template TO crossclause_app;

ALTER TABLE crossclause.contract
  ADD COLUMN project_template_id uuid,
  ADD COLUMN project_template_version integer,
  ADD CHECK ((project_template_id IS NULL) = (project_template_version IS NULL)),
  ADD CHECK (project_template_id IS NULL OR starter_template_id IS NULL),
  ADD FOREIGN KEY (organisation_id, project_id, project_template_id, project_template_version)
    REFERENCES crossclause.project_template;

GRANT INSERT (project_template_id, project_template_version) ON crossclause.contract TO crossclause_app;
