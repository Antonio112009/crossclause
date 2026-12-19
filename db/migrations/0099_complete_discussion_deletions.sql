-- SPDX-License-Identifier: AGPL-3.0-only
ALTER TABLE crossclause.discussion_deletion_request
  ADD COLUMN operation_id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid();

CREATE FUNCTION crossclause.complete_discussion_deletion(target_organisation uuid, target_project uuid, target_request uuid)
RETURNS text LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
SET lock_timeout = '5s'
AS $$
DECLARE
  confirmation crossclause.discussion_deletion_request%ROWTYPE;
  outcome text;
  eligible boolean;
  previous_organisation text;
  previous_actor text;
BEGIN
  IF current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'Discussion deletion requires a fresh snapshot after locking';
  END IF;

  SELECT request.* INTO confirmation FROM crossclause.discussion_deletion_request AS request
  WHERE (request.organisation_id, request.project_id, request.request_id) = (target_organisation, target_project, target_request)
  FOR UPDATE;
  IF NOT FOUND THEN RETURN 'missing'; END IF;

  SELECT result.decision INTO outcome FROM crossclause.discussion_deletion_outcome AS result
  WHERE (result.organisation_id, result.project_id, result.request_id) = (target_organisation, target_project, target_request);
  IF FOUND THEN RETURN outcome; END IF;

  outcome := 'cancelled';
  IF EXISTS (
    SELECT FROM crossclause.membership AS owner
    WHERE owner.organisation_id = target_organisation AND owner.account_id = confirmation.recorded_by
      AND owner.permission_role = 'owner' AND owner.revoked_at IS NULL
    FOR SHARE
  ) THEN
    LOCK TABLE crossclause.project_retention_event, crossclause.project_preservation_hold_event IN SHARE MODE;

    -- The parent lock excludes new replies and reactions that reference the note.
    PERFORM FROM crossclause.clause_note AS note
    WHERE (note.organisation_id, note.project_id, note.contract_id, note.note_id) =
          (target_organisation, target_project, confirmation.contract_id, confirmation.note_id)
    FOR UPDATE;

    IF FOUND THEN
      -- Lock existing reactions before checking the reviewed count, including concurrent removals.
      PERFORM FROM crossclause.clause_note_reaction AS reaction
      WHERE (reaction.organisation_id, reaction.project_id, reaction.contract_id, reaction.note_id) =
            (target_organisation, target_project, confirmation.contract_id, confirmation.note_id)
      FOR UPDATE;

      previous_organisation := current_setting('crossclause.organisation_id', true);
      previous_actor := current_setting('crossclause.actor_id', true);
      PERFORM set_config('crossclause.organisation_id', target_organisation::text, true);
      PERFORM set_config('crossclause.actor_id', confirmation.recorded_by::text, true);

      SELECT EXISTS (
        SELECT FROM crossclause.discussion_deletion_candidate AS candidate
        WHERE (candidate.organisation_id, candidate.project_id, candidate.contract_id, candidate.note_id,
               candidate.anchor_revision, candidate.policy_version, candidate.hold_version, candidate.activity_position,
               candidate.reaction_count) =
              (target_organisation, target_project, confirmation.contract_id, confirmation.note_id,
               confirmation.anchor_revision, confirmation.policy_version, confirmation.hold_version, confirmation.activity_position,
               confirmation.reaction_count)
          AND candidate.review_at <= statement_timestamp()
      ) INTO eligible;
      PERFORM set_config('crossclause.organisation_id', coalesce(previous_organisation, ''), true);
      PERFORM set_config('crossclause.actor_id', coalesce(previous_actor, ''), true);

      IF eligible THEN
        DELETE FROM crossclause.clause_note_activity AS activity
        WHERE (activity.organisation_id, activity.project_id, activity.contract_id, activity.note_id) =
              (target_organisation, target_project, confirmation.contract_id, confirmation.note_id);
        DELETE FROM crossclause.clause_note_reaction AS reaction
        WHERE (reaction.organisation_id, reaction.project_id, reaction.contract_id, reaction.note_id) =
              (target_organisation, target_project, confirmation.contract_id, confirmation.note_id);
        DELETE FROM crossclause.clause_note AS note
        WHERE (note.organisation_id, note.project_id, note.contract_id, note.note_id) =
              (target_organisation, target_project, confirmation.contract_id, confirmation.note_id);
        IF NOT FOUND THEN RAISE EXCEPTION 'The locked discussion could not be removed'; END IF;
        outcome := 'completed';
      END IF;
    END IF;
  END IF;

  INSERT INTO crossclause.discussion_deletion_outcome (organisation_id, project_id, request_id, decision)
  VALUES (target_organisation, target_project, target_request, outcome);
  RETURN outcome;
END
$$;

REVOKE ALL ON FUNCTION crossclause.complete_discussion_deletion(uuid, uuid, uuid) FROM PUBLIC;
