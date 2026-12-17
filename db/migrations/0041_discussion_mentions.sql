-- SPDX-License-Identifier: AGPL-3.0-only
CREATE POLICY discussion_directory_grant_read ON crossclause.project_grant FOR SELECT TO crossclause_migrator
  USING (organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid AND revoked_at IS NULL);

CREATE POLICY discussion_directory_project_read ON crossclause.project FOR SELECT TO crossclause_migrator
  USING (organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid);

CREATE POLICY discussion_directory_account_read ON crossclause.account FOR SELECT TO crossclause_migrator
  USING (EXISTS (
    SELECT FROM crossclause.membership AS member
    WHERE member.account_id = account.account_id
      AND member.organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
      AND member.revoked_at IS NULL
  ));

CREATE FUNCTION crossclause.discussion_colleagues(target_organisation uuid, target_project uuid)
  RETURNS TABLE (account_id uuid, display_name text)
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
AS $directory$
  WITH eligible AS MATERIALIZED (
    SELECT member.account_id
    FROM crossclause.membership AS member
    WHERE member.organisation_id = target_organisation
      AND member.revoked_at IS NULL AND member.permission_role IN ('owner', 'editor', 'reviewer')
      AND (member.permission_role = 'owner' OR EXISTS (
        SELECT FROM crossclause.project_grant AS grant_row
        WHERE (grant_row.organisation_id, grant_row.project_id, grant_row.account_id)
          = (target_organisation, target_project, member.account_id) AND grant_row.revoked_at IS NULL
      ))
  )
  SELECT actor.account_id, actor.display_name
  FROM eligible AS colleague JOIN crossclause.account AS actor USING (account_id)
  WHERE target_organisation = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
    AND EXISTS (SELECT FROM crossclause.project WHERE (organisation_id, project_id) = (target_organisation, target_project))
    AND EXISTS (SELECT FROM eligible WHERE eligible.account_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid)
    AND colleague.account_id <> nullif(current_setting('crossclause.actor_id', true), '')::uuid
$directory$;

REVOKE ALL ON FUNCTION crossclause.discussion_colleagues(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION crossclause.discussion_colleagues(uuid, uuid) TO crossclause_app;

ALTER TABLE crossclause.clause_note_activity
  ADD COLUMN mention_id uuid,
  ADD COLUMN mention_name text,
  ADD FOREIGN KEY (organisation_id, mention_id) REFERENCES crossclause.membership,
  ADD CHECK (
    (mention_id IS NULL AND mention_name IS NULL)
    OR (kind = 'reply' AND mention_id IS NOT NULL AND mention_name IS NOT NULL
      AND char_length(btrim(mention_name)) BETWEEN 1 AND 160)
  );

CREATE POLICY discussion_mention_eligible ON crossclause.clause_note_activity AS RESTRICTIVE FOR INSERT TO crossclause_app
  WITH CHECK (mention_id IS NULL OR EXISTS (
    SELECT FROM crossclause.discussion_colleagues(organisation_id, project_id) AS colleague
    WHERE (colleague.account_id, colleague.display_name) = (mention_id, mention_name)
  ));

GRANT INSERT (mention_id, mention_name) ON crossclause.clause_note_activity TO crossclause_app;

CREATE INDEX clause_activity_by_mention ON crossclause.clause_note_activity (organisation_id, mention_id)
  WHERE mention_id IS NOT NULL;

CREATE OR REPLACE VIEW crossclause.clause_reply_notification
  WITH (security_invoker = true, security_barrier = true) AS
SELECT note.organisation_id, note.project_id, note.contract_id, note.note_id,
  reply.activity_id, actor.id AS recipient_id, reply.author_name AS reply_author, reply.created_at AS replied_at,
  CASE WHEN reply.mention_id = actor.id THEN 'mention' ELSE 'reply' END AS event_type
FROM crossclause.clause_note AS note
JOIN crossclause.clause_note_activity AS reply USING (organisation_id, project_id, contract_id, note_id)
CROSS JOIN LATERAL (SELECT nullif(current_setting('crossclause.actor_id', true), '')::uuid AS id) AS actor
WHERE note.organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
  AND (note.author_id = actor.id OR reply.mention_id = actor.id)
  AND reply.kind = 'reply' AND reply.author_id <> actor.id;
