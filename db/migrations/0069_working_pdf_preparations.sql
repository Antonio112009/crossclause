-- SPDX-License-Identifier: AGPL-3.0-only
ALTER TABLE crossclause.document_export_event
  ALTER COLUMN snapshot_id DROP NOT NULL,
  ADD CONSTRAINT document_export_event_snapshot_required
    CHECK (snapshot_id IS NOT NULL OR format = 'pdf');

CREATE POLICY working_pdf_preparation_editor_append ON crossclause.document_export_event FOR INSERT TO crossclause_app
  WITH CHECK (
    format = 'pdf' AND snapshot_id IS NULL
    AND organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
    AND actor_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
    AND crossclause.has_project_editor_grant(organisation_id, project_id)
    AND EXISTS (
      SELECT FROM crossclause.contract_revision AS saved
      WHERE (saved.organisation_id, saved.project_id, saved.contract_id, saved.revision)
        = (document_export_event.organisation_id, document_export_event.project_id,
           document_export_event.contract_id, document_export_event.revision)
    )
  );
