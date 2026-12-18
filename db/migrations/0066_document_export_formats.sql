-- SPDX-License-Identifier: AGPL-3.0-only
ALTER TABLE crossclause.word_export_event RENAME TO document_export_event;
ALTER TABLE crossclause.document_export_event
  ADD COLUMN format text NOT NULL DEFAULT 'word' CHECK (format IN ('word', 'pdf'));

GRANT INSERT (format) ON crossclause.document_export_event TO crossclause_app;

CREATE VIEW crossclause.word_export_event WITH (security_invoker = true) AS
SELECT event_id, organisation_id, project_id, contract_id, snapshot_id, revision,
  actor_id, actor_name, request_id, created_at
FROM crossclause.document_export_event
WHERE format = 'word'
WITH LOCAL CHECK OPTION;

GRANT SELECT ON crossclause.word_export_event TO crossclause_app;
GRANT INSERT (organisation_id, project_id, contract_id, snapshot_id, revision, request_id)
  ON crossclause.word_export_event TO crossclause_app;
