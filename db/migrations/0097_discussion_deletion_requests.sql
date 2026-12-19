-- SPDX-License-Identifier: AGPL-3.0-only
CREATE VIEW crossclause.discussion_deletion_candidate
  WITH (security_invoker = true, security_barrier = true) AS
SELECT note.organisation_id, note.project_id, note.contract_id, note.note_id, note.anchor_revision,
  greatest(note.created_at, activity.latest) AS activity_at,
  greatest(note.created_at, activity.latest) + policy.discussion_days * interval '24 hours' AS review_at,
  policy.version AS policy_version, coalesce(hold.version, 0) AS hold_version,
  coalesce(activity.position, 0) AS activity_position, activity.replies,
  (SELECT count(*) FROM crossclause.clause_note_reaction AS reaction
    WHERE (reaction.organisation_id, reaction.project_id, reaction.contract_id, reaction.note_id)
      = (note.organisation_id, note.project_id, note.contract_id, note.note_id)) AS reaction_count
FROM crossclause.clause_note AS note
JOIN LATERAL (
  SELECT version, discussion_days FROM crossclause.project_retention_event AS event
  WHERE (event.organisation_id, event.project_id) = (note.organisation_id, note.project_id)
  ORDER BY version DESC LIMIT 1
) AS policy ON true
LEFT JOIN LATERAL (
  SELECT version, active FROM crossclause.project_preservation_hold_event AS event
  WHERE (event.organisation_id, event.project_id) = (note.organisation_id, note.project_id)
  ORDER BY version DESC LIMIT 1
) AS hold ON true
CROSS JOIN LATERAL (
  SELECT max(activity.created_at) AS latest, max(activity.position) AS position,
    count(*) FILTER (WHERE activity.kind = 'reply') AS replies
  FROM crossclause.clause_note_activity AS activity
  WHERE (activity.organisation_id, activity.project_id, activity.contract_id, activity.note_id)
      = (note.organisation_id, note.project_id, note.contract_id, note.note_id)
    AND activity.applied
) AS activity
WHERE note.organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
  AND policy.discussion_days IS NOT NULL AND hold.active IS NOT TRUE
  AND EXISTS (
    SELECT FROM crossclause.membership AS owner
    WHERE owner.organisation_id = note.organisation_id
      AND owner.account_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
      AND owner.permission_role = 'owner' AND owner.revoked_at IS NULL
  );

GRANT SELECT ON crossclause.discussion_deletion_candidate TO crossclause_app;

-- Keep the scope after the source discussion is removed.
CREATE TABLE crossclause.discussion_deletion_request (
  organisation_id uuid NOT NULL,
  project_id uuid NOT NULL,
  contract_id uuid NOT NULL,
  note_id uuid NOT NULL,
  anchor_revision integer NOT NULL CHECK (anchor_revision > 0),
  policy_version integer NOT NULL CHECK (policy_version > 0),
  hold_version integer NOT NULL CHECK (hold_version >= 0 AND hold_version % 2 = 0),
  activity_position integer NOT NULL CHECK (activity_position >= 0),
  reaction_count bigint NOT NULL CHECK (reaction_count >= 0),
  request_id uuid NOT NULL,
  recorded_by uuid NOT NULL,
  author_name text NOT NULL CHECK (char_length(btrim(author_name)) BETWEEN 1 AND 160),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organisation_id, project_id, request_id),
  UNIQUE (organisation_id, project_id, contract_id, note_id, policy_version, hold_version, activity_position, reaction_count)
);

ALTER TABLE crossclause.discussion_deletion_request ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.discussion_deletion_request FORCE ROW LEVEL SECURITY;

CREATE POLICY discussion_deletion_request_read_owner ON crossclause.discussion_deletion_request FOR SELECT TO crossclause_app
  USING (organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid AND EXISTS (
    SELECT FROM crossclause.membership AS owner
    WHERE owner.organisation_id = discussion_deletion_request.organisation_id
      AND owner.account_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
      AND owner.permission_role = 'owner' AND owner.revoked_at IS NULL
  ));

CREATE POLICY discussion_deletion_request_append_owner ON crossclause.discussion_deletion_request FOR INSERT TO crossclause_app
  WITH CHECK (
    recorded_by = nullif(current_setting('crossclause.actor_id', true), '')::uuid
    AND author_name = (SELECT actor.display_name FROM crossclause.account AS actor WHERE actor.account_id = recorded_by)
    AND EXISTS (
      SELECT FROM crossclause.discussion_deletion_candidate AS candidate
      WHERE (candidate.organisation_id, candidate.project_id, candidate.contract_id, candidate.note_id,
             candidate.anchor_revision, candidate.policy_version, candidate.hold_version, candidate.activity_position,
             candidate.reaction_count)
          = (discussion_deletion_request.organisation_id, discussion_deletion_request.project_id,
             discussion_deletion_request.contract_id, discussion_deletion_request.note_id,
             discussion_deletion_request.anchor_revision, discussion_deletion_request.policy_version,
             discussion_deletion_request.hold_version, discussion_deletion_request.activity_position,
             discussion_deletion_request.reaction_count)
        AND candidate.review_at <= statement_timestamp()
    )
  );

GRANT SELECT ON crossclause.discussion_deletion_request TO crossclause_app;
GRANT INSERT (organisation_id, project_id, contract_id, note_id, anchor_revision, policy_version, hold_version,
  activity_position, reaction_count, request_id, recorded_by, author_name) ON crossclause.discussion_deletion_request TO crossclause_app;
