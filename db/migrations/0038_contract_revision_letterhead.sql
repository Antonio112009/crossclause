-- SPDX-License-Identifier: AGPL-3.0-only
ALTER TABLE crossclause.contract_revision
  ADD COLUMN letterhead jsonb CHECK (letterhead IS NULL OR jsonb_typeof(letterhead) = 'object');

GRANT INSERT (letterhead) ON crossclause.contract_revision TO crossclause_app;

CREATE POLICY letterhead_project_editor_read ON crossclause.letterhead_version FOR SELECT TO crossclause_app
  USING (
    organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
    AND crossclause.can_edit_project(
      organisation_id, nullif(current_setting('crossclause.presentation_project_id', true), '')::uuid
    )
  );
