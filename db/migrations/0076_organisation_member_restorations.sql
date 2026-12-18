-- SPDX-License-Identifier: AGPL-3.0-only
ALTER TABLE crossclause.organisation_member_revocation
  ADD UNIQUE (organisation_id, event_id, affected_id);

CREATE TABLE crossclause.organisation_member_restoration (
  organisation_id uuid NOT NULL,
  removal_event_id bigint NOT NULL,
  affected_id uuid NOT NULL,
  request_id uuid NOT NULL,
  actor_id uuid NOT NULL,
  actor_name text NOT NULL,
  created_at timestamptz NOT NULL,
  PRIMARY KEY (organisation_id, removal_event_id),
  UNIQUE (organisation_id, request_id),
  FOREIGN KEY (organisation_id, removal_event_id, affected_id)
    REFERENCES crossclause.organisation_member_revocation (organisation_id, event_id, affected_id),
  FOREIGN KEY (organisation_id, actor_id) REFERENCES crossclause.membership
);

CREATE INDEX organisation_member_restoration_period
  ON crossclause.organisation_member_restoration (organisation_id, affected_id, created_at);
ALTER TABLE crossclause.organisation_member_restoration ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.organisation_member_restoration FORCE ROW LEVEL SECURITY;

CREATE POLICY organisation_member_restoration_owner_read ON crossclause.organisation_member_restoration
  FOR SELECT TO crossclause_app USING (EXISTS (
    SELECT FROM crossclause.membership AS owner
    WHERE owner.organisation_id = organisation_member_restoration.organisation_id
      AND owner.permission_role = 'owner' AND owner.revoked_at IS NULL
  ));
CREATE POLICY organisation_member_restoration_definer_read ON crossclause.organisation_member_restoration
  FOR SELECT TO crossclause_migrator USING (
    crossclause.manages_project_access(organisation_id)
    OR (organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
      AND affected_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid)
  );
CREATE POLICY organisation_member_restoration_definer_append ON crossclause.organisation_member_restoration
  FOR INSERT TO crossclause_migrator WITH CHECK (
    crossclause.manages_project_access(organisation_id)
    AND actor_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
  );
GRANT SELECT ON crossclause.organisation_member_restoration TO crossclause_app;

CREATE POLICY organisation_member_restoration_target_account ON crossclause.account
  FOR SELECT TO crossclause_migrator USING (
    account_id = nullif(current_setting('crossclause.member_revocation_target', true), '')::uuid
    AND EXISTS (
      SELECT FROM crossclause.membership AS member
      WHERE member.account_id = account.account_id AND member.revoked_at IS NOT NULL
        AND crossclause.manages_project_access(member.organisation_id)
    )
  );

CREATE POLICY organisation_member_owner_restore ON crossclause.membership
  FOR UPDATE TO crossclause_migrator
  USING (
    crossclause.manages_project_access(organisation_id) AND permission_role <> 'owner' AND revoked_at IS NOT NULL
    AND account_id = nullif(current_setting('crossclause.member_revocation_target', true), '')::uuid
  )
  WITH CHECK (
    crossclause.manages_project_access(organisation_id) AND permission_role <> 'owner' AND revoked_at IS NULL
    AND account_id = nullif(current_setting('crossclause.member_revocation_target', true), '')::uuid
  );

-- Also reject stale invitations issued concurrently or to a previous email address.
CREATE POLICY invitation_accepts_current_membership_period ON crossclause.project_invitation
  AS RESTRICTIVE FOR UPDATE TO crossclause_migrator USING (true)
  WITH CHECK (accepted_by IS NULL OR NOT EXISTS (
    SELECT FROM crossclause.organisation_member_restoration AS restored
    WHERE restored.organisation_id = project_invitation.organisation_id
      AND restored.affected_id = project_invitation.accepted_by
      AND restored.created_at >= project_invitation.created_at
  ));

CREATE FUNCTION crossclause.restore_organisation_member(
  target_organisation uuid, expected_removal bigint, restoration_request uuid
)
  RETURNS boolean
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
AS $restore$
DECLARE
  current_actor uuid := nullif(current_setting('crossclause.actor_id', true), '')::uuid;
  recorded crossclause.organisation_member_restoration%ROWTYPE;
  removal crossclause.organisation_member_revocation%ROWTYPE;
  previous_target text := current_setting('crossclause.member_revocation_target', true);
  initiator_name text;
  target_email text;
  invitations_to_revoke uuid[];
  restored_at timestamptz;
BEGIN
  IF crossclause.manages_project_access(target_organisation) IS NOT TRUE
    OR expected_removal IS NULL OR restoration_request IS NULL
  THEN
    RETURN false;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('organisation-member-revocation:' || target_organisation::text, 0));
  IF crossclause.manages_project_access(target_organisation) IS NOT TRUE THEN
    RETURN false;
  END IF;
  SELECT history.* INTO recorded FROM crossclause.organisation_member_restoration AS history
    WHERE history.organisation_id = target_organisation AND history.request_id = restoration_request;
  IF FOUND THEN
    RETURN recorded.actor_id = current_actor AND recorded.removal_event_id = expected_removal;
  END IF;
  SELECT history.* INTO removal FROM crossclause.organisation_member_revocation AS history
    WHERE history.organisation_id = target_organisation AND history.event_id = expected_removal;
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  PERFORM set_config('crossclause.member_revocation_target', removal.affected_id::text, true);
  SELECT initiator.display_name, identity.email INTO initiator_name, target_email
  FROM crossclause.membership AS member
  JOIN crossclause.account AS affected ON affected.account_id = member.account_id
  JOIN crossclause_auth."user" AS identity ON identity.id = affected.auth_user_id
  JOIN crossclause.account AS initiator ON initiator.account_id = current_actor
  WHERE member.organisation_id = target_organisation AND member.account_id = removal.affected_id
    AND member.revoked_at = removal.created_at AND member.joined_at = removal.membership_joined_at
    AND member.permission_role = removal.affected_role;
  IF NOT FOUND THEN
    PERFORM set_config('crossclause.member_revocation_target', coalesce(previous_target, ''), true);
    RETURN false;
  END IF;

  -- Redemption holds the invitation row before changing its grant.
  SELECT ARRAY(
    SELECT pending.invitation_id FROM crossclause.project_invitation AS pending
    WHERE pending.organisation_id = target_organisation AND pending.recipient_email = target_email
      AND pending.accepted_at IS NULL AND pending.revoked_at IS NULL AND pending.expires_at > clock_timestamp()
    ORDER BY pending.invitation_id FOR UPDATE
  ) INTO invitations_to_revoke;
  UPDATE crossclause.project_invitation AS pending SET revoked_at = greatest(clock_timestamp(), pending.created_at)
    WHERE pending.invitation_id = ANY(invitations_to_revoke);
  UPDATE crossclause.project_grant AS access SET revoked_at = greatest(clock_timestamp(), access.granted_at)
    WHERE access.organisation_id = target_organisation AND access.account_id = removal.affected_id
      AND access.revoked_at IS NULL;

  restored_at := greatest(clock_timestamp(), removal.created_at + interval '1 microsecond');
  UPDATE crossclause.membership AS member SET joined_at = restored_at, revoked_at = NULL
    WHERE member.organisation_id = target_organisation AND member.account_id = removal.affected_id
      AND member.revoked_at = removal.created_at AND member.joined_at = removal.membership_joined_at
      AND member.permission_role = removal.affected_role;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'The organisation membership could not be restored';
  END IF;
  PERFORM set_config('crossclause.member_revocation_target', coalesce(previous_target, ''), true);

  INSERT INTO crossclause.organisation_member_restoration
    (organisation_id, removal_event_id, affected_id, request_id, actor_id, actor_name, created_at)
  VALUES (target_organisation, expected_removal, removal.affected_id, restoration_request,
    current_actor, initiator_name, restored_at);
  RETURN true;
END;
$restore$;

REVOKE ALL ON FUNCTION crossclause.restore_organisation_member(uuid, bigint, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION crossclause.restore_organisation_member(uuid, bigint, uuid) TO crossclause_app;
