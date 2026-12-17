-- SPDX-License-Identifier: AGPL-3.0-only
CREATE TABLE crossclause.project_folder (
  organisation_id uuid NOT NULL,
  project_id uuid NOT NULL,
  folder_id uuid NOT NULL,
  parent_folder_id uuid,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 160),
  settings_version integer NOT NULL DEFAULT 1 CHECK (settings_version > 0),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organisation_id, project_id, folder_id),
  FOREIGN KEY (organisation_id, project_id) REFERENCES crossclause.project,
  FOREIGN KEY (organisation_id, project_id, parent_folder_id) REFERENCES crossclause.project_folder,
  FOREIGN KEY (organisation_id, created_by) REFERENCES crossclause.membership,
  CHECK (parent_folder_id IS DISTINCT FROM folder_id)
);

CREATE INDEX project_folder_children ON crossclause.project_folder (organisation_id, project_id, parent_folder_id, name, folder_id);

ALTER TABLE crossclause.project_folder ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.project_folder FORCE ROW LEVEL SECURITY;

CREATE POLICY project_folder_read_in_project ON crossclause.project_folder FOR SELECT TO crossclause_app
  USING (EXISTS (
    SELECT FROM crossclause.project AS p
    WHERE (p.organisation_id, p.project_id) = (project_folder.organisation_id, project_folder.project_id)
  ));

CREATE POLICY project_folder_create_editor ON crossclause.project_folder FOR INSERT TO crossclause_app
  WITH CHECK (
    created_by = nullif(current_setting('crossclause.actor_id', true), '')::uuid
    AND crossclause.can_edit_project(organisation_id, project_id)
  );

CREATE POLICY project_folder_rename_editor ON crossclause.project_folder FOR UPDATE TO crossclause_app
  USING (crossclause.can_edit_project(organisation_id, project_id))
  WITH CHECK (crossclause.can_edit_project(organisation_id, project_id));

GRANT SELECT ON crossclause.project_folder TO crossclause_app;
GRANT INSERT (organisation_id, project_id, folder_id, parent_folder_id, name, created_by)
  ON crossclause.project_folder TO crossclause_app;
GRANT UPDATE (name, settings_version) ON crossclause.project_folder TO crossclause_app;
