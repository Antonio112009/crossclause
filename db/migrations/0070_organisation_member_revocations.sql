-- SPDX-License-Identifier: AGPL-3.0-only
CREATE TABLE crossclause.organisation_member_revocation (
  event_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  organisation_id uuid NOT NULL REFERENCES crossclause.organisation,
  request_id uuid NOT NULL,
  actor_id uuid NOT NULL,
  actor_name text NOT NULL,
  affected_id uuid NOT NULL,
  affected_name text NOT NULL,
  membership_joined_at timestamptz NOT NULL,
  affected_role text NOT NULL CHECK (affected_role IN ('editor', 'reviewer', 'reader')),
  created_at timestamptz NOT NULL,
  UNIQUE (organisation_id, request_id),
  FOREIGN KEY (organisation_id, actor_id) REFERENCES crossclause.membership,
  FOREIGN KEY (organisation_id, affected_id) REFERENCES crossclause.membership
);

CREATE INDEX organisation_member_revocation_timeline
  ON crossclause.organisation_member_revocation (organisation_id, event_id DESC);
ALTER TABLE crossclause.organisation_member_revocation ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.organisation_member_revocation FORCE ROW LEVEL SECURITY;

CREATE POLICY organisation_member_revocation_owner_read ON crossclause.organisation_member_revocation
  FOR SELECT TO crossclause_app USING (EXISTS (
    SELECT FROM crossclause.membership AS owner
    WHERE owner.organisation_id = organisation_member_revocation.organisation_id
      AND owner.permission_role = 'owner' AND owner.revoked_at IS NULL
  ));
CREATE POLICY organisation_member_revocation_definer_read ON crossclause.organisation_member_revocation
  FOR SELECT TO crossclause_migrator USING (crossclause.manages_project_access(organisation_id));
CREATE POLICY organisation_member_revocation_definer_append ON crossclause.organisation_member_revocation
  FOR INSERT TO crossclause_migrator WITH CHECK (
    crossclause.manages_project_access(organisation_id)
    AND actor_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
  );
GRANT SELECT ON crossclause.organisation_member_revocation TO crossclause_app;

CREATE POLICY organisation_member_revocation_target_read ON crossclause.membership
  FOR SELECT TO crossclause_migrator USING (
    organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
    AND permission_role <> 'owner' AND revoked_at IS NOT NULL
    AND account_id = nullif(current_setting('crossclause.member_revocation_target', true), '')::uuid
  );

CREATE POLICY organisation_member_owner_revoke ON crossclause.membership
  FOR UPDATE TO crossclause_migrator
  USING (permission_role <> 'owner' AND revoked_at IS NULL AND crossclause.manages_project_access(organisation_id))
  WITH CHECK (permission_role <> 'owner' AND revoked_at IS NOT NULL AND crossclause.manages_project_access(organisation_id));

CREATE FUNCTION crossclause.revoke_organisation_member(
  target_organisation uuid, recipient uuid, expected_membership text, removal_request uuid
)
  RETURNS boolean
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
AS $revoke$
DECLARE
  current_actor uuid := nullif(current_setting('crossclause.actor_id', true), '')::uuid;
  recorded crossclause.organisation_member_revocation%ROWTYPE;
  actor_name text;
  recipient_name text;
  recipient_role text;
  recipient_joined timestamptz;
  removed_at timestamptz;
  updated_members bigint;
  previous_target text := current_setting('crossclause.member_revocation_target', true);
BEGIN
  IF crossclause.manages_project_access(target_organisation) IS NOT TRUE OR recipient IS NULL
    OR expected_membership IS NULL OR removal_request IS NULL
  THEN
    RETURN false;
  END IF;

  -- Requests and replays are serialised within the affected organisation.
  PERFORM pg_advisory_xact_lock(hashtextextended('organisation-member-revocation:' || target_organisation::text, 0));
  IF crossclause.manages_project_access(target_organisation) IS NOT TRUE THEN
    RETURN false;
  END IF;
  SELECT history.* INTO recorded FROM crossclause.organisation_member_revocation AS history
    WHERE history.organisation_id = target_organisation AND history.request_id = removal_request;
  IF FOUND THEN
    RETURN recorded.actor_id = current_actor AND recorded.affected_id = recipient
      AND extract(epoch FROM recorded.membership_joined_at)::text = expected_membership;
  END IF;

  SELECT initiator.display_name, affected.display_name, member.permission_role, member.joined_at
    INTO actor_name, recipient_name, recipient_role, recipient_joined
  FROM crossclause.membership AS member
  JOIN crossclause.account AS affected ON affected.account_id = member.account_id
  JOIN crossclause.account AS initiator ON initiator.account_id = current_actor
  WHERE member.organisation_id = target_organisation AND member.account_id = recipient
    AND member.revoked_at IS NULL AND member.permission_role <> 'owner'
    AND extract(epoch FROM member.joined_at)::text = expected_membership;
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  removed_at := greatest(clock_timestamp(), recipient_joined);
  -- The revoked row must remain visible to the migration role for this UPDATE's row policy.
  PERFORM set_config('crossclause.member_revocation_target', recipient::text, true);
  UPDATE crossclause.membership AS member SET revoked_at = removed_at
    WHERE member.organisation_id = target_organisation AND member.account_id = recipient
      AND member.joined_at = recipient_joined AND member.permission_role = recipient_role AND member.revoked_at IS NULL;
  GET DIAGNOSTICS updated_members = ROW_COUNT;
  PERFORM set_config('crossclause.member_revocation_target', coalesce(previous_target, ''), true);
  IF updated_members <> 1 THEN
    RETURN false;
  END IF;

  INSERT INTO crossclause.organisation_member_revocation
    (organisation_id, request_id, actor_id, actor_name, affected_id, affected_name, membership_joined_at, affected_role, created_at)
  VALUES (target_organisation, removal_request, current_actor, actor_name, recipient,
    recipient_name, recipient_joined, recipient_role, removed_at);
  RETURN true;
END;
$revoke$;

REVOKE ALL ON FUNCTION crossclause.revoke_organisation_member(uuid, uuid, text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION crossclause.revoke_organisation_member(uuid, uuid, text, uuid) TO crossclause_app;
