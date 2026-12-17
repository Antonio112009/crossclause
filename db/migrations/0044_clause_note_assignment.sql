-- SPDX-License-Identifier: AGPL-3.0-only
ALTER TABLE crossclause.clause_note_activity
  ADD COLUMN assignee_id uuid,
  ADD COLUMN assignee_name text,
  ADD FOREIGN KEY (organisation_id, assignee_id) REFERENCES crossclause.membership,
  DROP CONSTRAINT clause_note_activity_kind_check,
  DROP CONSTRAINT clause_note_activity_check,
  ADD CONSTRAINT clause_note_activity_valid_kind CHECK (kind IN ('reply', 'resolve', 'reopen', 'assign', 'unassign')),
  ADD CONSTRAINT clause_note_activity_valid_body CHECK (
    (kind = 'reply' AND applied AND body IS NOT NULL AND char_length(btrim(body)) BETWEEN 1 AND 10000)
    OR (kind <> 'reply' AND body IS NULL)
  ),
  ADD CONSTRAINT clause_note_activity_valid_assignee CHECK (
    (kind <> 'assign' AND assignee_id IS NULL AND assignee_name IS NULL)
    OR (kind = 'assign' AND assignee_id IS NOT NULL AND assignee_name IS NOT NULL
      AND char_length(btrim(assignee_name)) BETWEEN 1 AND 160)
  );

CREATE POLICY discussion_assignment_eligible ON crossclause.clause_note_activity AS RESTRICTIVE FOR INSERT TO crossclause_app
  WITH CHECK (assignee_id IS NULL OR (assignee_id = author_id AND assignee_name = author_name) OR EXISTS (
    SELECT FROM crossclause.discussion_colleagues(organisation_id, project_id) AS colleague
    WHERE (colleague.account_id, colleague.display_name) = (assignee_id, assignee_name)
  ));

GRANT INSERT (assignee_id, assignee_name) ON crossclause.clause_note_activity TO crossclause_app;

CREATE INDEX clause_activity_by_assignee ON crossclause.clause_note_activity (organisation_id, assignee_id)
  WHERE assignee_id IS NOT NULL AND applied;

CREATE OR REPLACE VIEW crossclause.clause_reply_notification
  WITH (security_invoker = true, security_barrier = true) AS
SELECT note.organisation_id, note.project_id, note.contract_id, note.note_id,
  reply.activity_id, actor.id AS recipient_id, reply.author_name AS reply_author, reply.created_at AS replied_at,
  CASE WHEN reply.kind = 'assign' THEN 'assignment'
    WHEN reply.mention_id = actor.id THEN 'mention' ELSE 'reply' END AS event_type
FROM crossclause.clause_note AS note
JOIN crossclause.clause_note_activity AS reply USING (organisation_id, project_id, contract_id, note_id)
CROSS JOIN LATERAL (SELECT nullif(current_setting('crossclause.actor_id', true), '')::uuid AS id) AS actor
WHERE note.organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
  AND reply.applied AND reply.author_id <> actor.id
  AND ((reply.kind = 'reply' AND (note.author_id = actor.id OR reply.mention_id = actor.id))
    OR (reply.kind = 'assign' AND reply.assignee_id = actor.id));
