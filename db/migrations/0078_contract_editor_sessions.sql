-- SPDX-License-Identifier: AGPL-3.0-only
ALTER TABLE crossclause.contract_revision
  ADD COLUMN editor_session_id uuid,
  ADD COLUMN editor_clause_id text,
  ADD CONSTRAINT contract_revision_editor_session_scope CHECK (
    (editor_clause_id IS NULL OR editor_session_id IS NOT NULL)
    AND (editor_session_id IS NULL OR (revision > 1 AND draft_edited))
  );

GRANT INSERT (editor_session_id, editor_clause_id) ON crossclause.contract_revision TO crossclause_app;
