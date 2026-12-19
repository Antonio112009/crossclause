-- SPDX-License-Identifier: AGPL-3.0-only
CREATE TABLE crossclause.organisation_member_role_change (
  event_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  organisation_id uuid NOT NULL REFERENCES crossclause.organisation,
  request_id uuid NOT NULL,
  actor_id uuid NOT NULL,
  actor_name text NOT NULL,
  affected_id uuid NOT NULL,
  affected_name text NOT NULL,
  membership_joined_at timestamptz NOT NULL,
  previous_event_id bigint NOT NULL CHECK (previous_event_id >= 0),
  previous_role text NOT NULL CHECK (previous_role IN ('editor', 'reviewer', 'reader')),
  next_role text NOT NULL CHECK (next_role IN ('editor', 'reviewer', 'reader') AND next_role <> previous_role),
  created_at timestamptz NOT NULL,
  UNIQUE (organisation_id, request_id),
  FOREIGN KEY (organisation_id, actor_id) REFERENCES crossclause.membership,
  FOREIGN KEY (organisation_id, affected_id) REFERENCES crossclause.membership
);

CREATE INDEX organisation_member_role_change_timeline
  ON crossclause.organisation_member_role_change (organisation_id, event_id DESC);
CREATE INDEX organisation_member_role_change_member
  ON crossclause.organisation_member_role_change (organisation_id, affected_id, event_id DESC);
ALTER TABLE crossclause.organisation_member_role_change ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.organisation_member_role_change FORCE ROW LEVEL SECURITY;

CREATE POLICY organisation_member_role_change_owner_read ON crossclause.organisation_member_role_change
  FOR SELECT TO crossclause_app USING (EXISTS (
    SELECT FROM crossclause.membership AS owner
    WHERE owner.organisation_id = organisation_member_role_change.organisation_id
      AND owner.permission_role = 'owner' AND owner.revoked_at IS NULL
  ));
CREATE POLICY organisation_member_role_change_definer_read ON crossclause.organisation_member_role_change
  FOR SELECT TO crossclause_migrator USING (
    crossclause.manages_project_access(organisation_id)
    OR (organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
      AND affected_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid)
  );
CREATE POLICY organisation_member_role_change_definer_append ON crossclause.organisation_member_role_change
  FOR INSERT TO crossclause_migrator WITH CHECK (
    crossclause.manages_project_access(organisation_id)
    AND actor_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
  );
GRANT SELECT ON crossclause.organisation_member_role_change TO crossclause_app;

CREATE POLICY organisation_member_owner_change_role ON crossclause.membership FOR UPDATE TO crossclause_migrator
  USING (
    crossclause.manages_project_access(organisation_id) AND permission_role <> 'owner' AND revoked_at IS NULL
    AND account_id = nullif(current_setting('crossclause.member_role_change_target', true), '')::uuid
  )
  WITH CHECK (
    crossclause.manages_project_access(organisation_id) AND permission_role <> 'owner' AND revoked_at IS NULL
    AND account_id = nullif(current_setting('crossclause.member_role_change_target', true), '')::uuid
  );

-- Keep invitations issued before a role change unavailable even if issued concurrently or to a previous email address.
CREATE POLICY invitation_accepts_current_member_role ON crossclause.project_invitation
  AS RESTRICTIVE FOR UPDATE TO crossclause_migrator USING (true)
  WITH CHECK (accepted_by IS NULL OR NOT EXISTS (
    SELECT FROM crossclause.organisation_member_role_change AS role_change
    WHERE role_change.organisation_id = project_invitation.organisation_id
      AND role_change.affected_id = project_invitation.accepted_by AND role_change.created_at >= project_invitation.created_at
  ));

CREATE FUNCTION crossclause.change_organisation_member_role(target_organisation uuid, recipient uuid,
  expected_membership text, expected_event bigint, selected_role text, role_request uuid)
  RETURNS text
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
AS $change$
DECLARE
  current_actor uuid := nullif(current_setting('crossclause.actor_id', true), '')::uuid;
  previous_target text := current_setting('crossclause.member_role_change_target', true);
  recorded crossclause.organisation_member_role_change%ROWTYPE;
  initiator_name text;
  recipient_name text;
  target_email text;
  recipient_role text;
  recipient_joined timestamptz;
  invitations_to_revoke uuid[];
  changed_at timestamptz;
BEGIN
  IF crossclause.manages_project_access(target_organisation) IS NOT TRUE OR recipient IS NULL
    OR expected_membership IS NULL OR expected_event IS NULL OR expected_event < 0 OR role_request IS NULL
    OR selected_role IS NULL OR selected_role NOT IN ('editor', 'reviewer', 'reader') THEN
    RETURN 'unavailable';
  END IF;

  -- Share the organisation lock with removal and restoration so they act on the same membership period.
  PERFORM pg_advisory_xact_lock(hashtextextended('organisation-member-revocation:' || target_organisation::text, 0));
  IF crossclause.manages_project_access(target_organisation) IS NOT TRUE THEN
    RETURN 'unavailable';
  END IF;
  SELECT history.* INTO recorded FROM crossclause.organisation_member_role_change AS history
    WHERE history.organisation_id = target_organisation AND history.request_id = role_request;
  IF FOUND THEN
    RETURN CASE WHEN recorded.actor_id = current_actor AND recorded.affected_id = recipient
      AND extract(epoch FROM recorded.membership_joined_at)::text = expected_membership
      AND recorded.previous_event_id = expected_event AND recorded.next_role = selected_role THEN 'saved' ELSE 'unavailable' END;
  END IF;

  SELECT initiator.display_name, affected.display_name, identity.email, member.permission_role, member.joined_at
    INTO initiator_name, recipient_name, target_email, recipient_role, recipient_joined
  FROM crossclause.membership AS member
  JOIN crossclause.account AS affected ON affected.account_id = member.account_id
  JOIN crossclause_auth."user" AS identity ON identity.id = affected.auth_user_id
  JOIN crossclause.account AS initiator ON initiator.account_id = current_actor
  WHERE member.organisation_id = target_organisation AND member.account_id = recipient
    AND member.revoked_at IS NULL AND member.permission_role <> 'owner';
  IF NOT FOUND THEN
    RETURN 'unavailable';
  END IF;
  IF extract(epoch FROM recipient_joined)::text <> expected_membership OR expected_event <> coalesce((
    SELECT max(history.event_id) FROM crossclause.organisation_member_role_change AS history
    WHERE history.organisation_id = target_organisation AND history.affected_id = recipient
  ), 0) THEN
    RETURN 'stale';
  END IF;
  IF recipient_role = selected_role THEN
    RETURN 'saved';
  END IF;

  -- Redemption holds the invitation row before changing its grant.
  SELECT ARRAY(
    SELECT pending.invitation_id FROM crossclause.project_invitation AS pending
    WHERE pending.organisation_id = target_organisation AND pending.recipient_email = target_email
      AND pending.accepted_at IS NULL AND pending.revoked_at IS NULL AND pending.expires_at > clock_timestamp()
    ORDER BY pending.invitation_id FOR UPDATE
  ) INTO invitations_to_revoke;
  PERFORM set_config('crossclause.member_role_change_target', recipient::text, true);
  UPDATE crossclause.membership AS member SET permission_role = selected_role
    WHERE member.organisation_id = target_organisation AND member.account_id = recipient
      AND member.joined_at = recipient_joined AND member.permission_role = recipient_role AND member.revoked_at IS NULL;
  IF NOT FOUND THEN
    PERFORM set_config('crossclause.member_role_change_target', coalesce(previous_target, ''), true);
    RETURN 'stale';
  END IF;
  PERFORM set_config('crossclause.member_role_change_target', coalesce(previous_target, ''), true);

  changed_at := clock_timestamp();
  UPDATE crossclause.project_invitation AS pending SET revoked_at = greatest(changed_at, pending.created_at)
    WHERE pending.invitation_id = ANY(invitations_to_revoke);
  INSERT INTO crossclause.organisation_member_role_change
    (organisation_id, request_id, actor_id, actor_name, affected_id, affected_name,
     membership_joined_at, previous_event_id, previous_role, next_role, created_at)
  VALUES (target_organisation, role_request, current_actor, initiator_name, recipient, recipient_name,
    recipient_joined, expected_event, recipient_role, selected_role, changed_at);
  RETURN 'saved';
END;
$change$;

REVOKE ALL ON FUNCTION crossclause.change_organisation_member_role(uuid, uuid, text, bigint, text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION crossclause.change_organisation_member_role(uuid, uuid, text, bigint, text, uuid) TO crossclause_app;
