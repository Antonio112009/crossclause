-- SPDX-License-Identifier: AGPL-3.0-only
CREATE INDEX clause_note_by_author ON crossclause.clause_note (organisation_id, author_id);

CREATE VIEW crossclause.clause_reply_notification
  WITH (security_invoker = true, security_barrier = true) AS
SELECT note.organisation_id, note.project_id, note.contract_id, note.note_id,
  reply.activity_id, note.author_id AS recipient_id, reply.author_name AS reply_author, reply.created_at AS replied_at
FROM crossclause.clause_note AS note
JOIN crossclause.clause_note_activity AS reply USING (organisation_id, project_id, contract_id, note_id)
WHERE note.organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
  AND note.author_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
  AND reply.kind = 'reply' AND reply.author_id <> note.author_id;

GRANT SELECT ON crossclause.clause_reply_notification TO crossclause_app;

CREATE TABLE crossclause.clause_reply_receipt (
  organisation_id uuid NOT NULL,
  project_id uuid NOT NULL,
  contract_id uuid NOT NULL,
  note_id uuid NOT NULL,
  activity_id uuid NOT NULL,
  recipient_id uuid NOT NULL,
  read_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organisation_id, project_id, contract_id, note_id, activity_id, recipient_id),
  FOREIGN KEY (organisation_id, project_id, contract_id, note_id, activity_id)
    REFERENCES crossclause.clause_note_activity ON DELETE CASCADE
);

ALTER TABLE crossclause.clause_reply_receipt ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.clause_reply_receipt FORCE ROW LEVEL SECURITY;

CREATE POLICY clause_reply_receipt_eligible_recipient ON crossclause.clause_reply_receipt
  FOR ALL TO crossclause_app
  USING (
    organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
    AND recipient_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
    AND EXISTS (
      SELECT FROM crossclause.clause_reply_notification AS visible
      WHERE (visible.organisation_id, visible.project_id, visible.contract_id, visible.note_id, visible.activity_id, visible.recipient_id)
        = (clause_reply_receipt.organisation_id, clause_reply_receipt.project_id, clause_reply_receipt.contract_id,
           clause_reply_receipt.note_id, clause_reply_receipt.activity_id, clause_reply_receipt.recipient_id)
    )
  );

GRANT SELECT, DELETE ON crossclause.clause_reply_receipt TO crossclause_app;
GRANT INSERT (organisation_id, project_id, contract_id, note_id, activity_id, recipient_id)
  ON crossclause.clause_reply_receipt TO crossclause_app;
