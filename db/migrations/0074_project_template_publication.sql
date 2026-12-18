-- SPDX-License-Identifier: AGPL-3.0-only
ALTER TABLE crossclause.project_template
  ADD COLUMN previous_version integer GENERATED ALWAYS AS (nullif(version - 1, 0)) STORED,
  ADD COLUMN publication_request_id uuid,
  ADD CHECK ((version = 1) = (publication_request_id IS NULL)),
  ADD FOREIGN KEY (organisation_id, project_id, template_id, previous_version)
    REFERENCES crossclause.project_template;

CREATE UNIQUE INDEX project_template_publication_request
  ON crossclause.project_template (organisation_id, project_id, template_id, publication_request_id)
  WHERE publication_request_id IS NOT NULL;

ALTER POLICY project_template_create_editor ON crossclause.project_template
  WITH CHECK (
    created_by = nullif(current_setting('crossclause.actor_id', true), '')::uuid
    AND crossclause.can_edit_project(organisation_id, project_id)
  );

GRANT INSERT (publication_request_id) ON crossclause.project_template TO crossclause_app;
