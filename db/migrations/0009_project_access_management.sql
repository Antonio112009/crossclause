-- SPDX-License-Identifier: AGPL-3.0-only
CREATE FUNCTION crossclause.manages_project_access(candidate_organisation uuid)
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SET search_path = pg_catalog, pg_temp
AS $owner$
  SELECT candidate_organisation = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
    AND EXISTS (
      SELECT FROM crossclause.membership AS owner
      WHERE owner.organisation_id = candidate_organisation
        AND owner.account_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
        AND owner.permission_role = 'owner' AND owner.revoked_at IS NULL
    )
$owner$;

REVOKE ALL ON FUNCTION crossclause.manages_project_access(uuid) FROM PUBLIC;

CREATE POLICY project_management_member_read ON crossclause.membership FOR SELECT TO crossclause_migrator
  USING (organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
    AND revoked_at IS NULL);

CREATE POLICY project_management_account_read ON crossclause.account FOR SELECT TO crossclause_migrator
  USING (EXISTS (
    SELECT FROM crossclause.membership AS member
    WHERE member.account_id = account.account_id AND member.revoked_at IS NULL
      AND crossclause.manages_project_access(member.organisation_id)
  ));

CREATE POLICY project_management_grant_read ON crossclause.project_grant FOR SELECT TO crossclause_migrator
  USING (crossclause.manages_project_access(organisation_id));

CREATE POLICY project_management_grant_revoke ON crossclause.project_grant FOR UPDATE TO crossclause_migrator
  USING (crossclause.manages_project_access(organisation_id))
  WITH CHECK (crossclause.manages_project_access(organisation_id) AND revoked_at IS NOT NULL);

CREATE FUNCTION crossclause.list_project_access(target_organisation uuid, target_project uuid)
  RETURNS TABLE (account_id uuid, display_name text, email text, permission_role text, grant_version text)
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
AS $people$
  SELECT actor.account_id, actor.display_name, identity.email, member.permission_role, extract(epoch FROM access.granted_at)::text
  FROM crossclause.project_grant AS access
  JOIN crossclause.membership AS member USING (organisation_id, account_id)
  JOIN crossclause.account AS actor USING (account_id)
  JOIN crossclause_auth."user" AS identity ON identity.id = actor.auth_user_id
  WHERE access.organisation_id = target_organisation AND access.project_id = target_project
    AND access.revoked_at IS NULL AND member.revoked_at IS NULL AND member.permission_role <> 'owner'
    AND crossclause.manages_project_access(target_organisation)
  ORDER BY actor.display_name, actor.account_id
$people$;

CREATE FUNCTION crossclause.revoke_project_access(target_organisation uuid, target_project uuid, recipient uuid, expected_grant text)
  RETURNS boolean
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
AS $revoke$
DECLARE
  target_email text;
  previous_revocation timestamptz;
  invitations_to_revoke uuid[];
BEGIN
  IF crossclause.manages_project_access(target_organisation) IS NOT TRUE THEN
    RETURN false;
  END IF;

  SELECT identity.email, access.revoked_at INTO target_email, previous_revocation
  FROM crossclause.project_grant AS access
  JOIN crossclause.membership AS member USING (organisation_id, account_id)
  JOIN crossclause.account AS actor USING (account_id)
  JOIN crossclause_auth."user" AS identity ON identity.id = actor.auth_user_id
  WHERE access.organisation_id = target_organisation AND access.project_id = target_project
    AND access.account_id = recipient AND member.revoked_at IS NULL AND member.permission_role <> 'owner'
    AND extract(epoch FROM access.granted_at)::text = expected_grant;
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  IF previous_revocation IS NOT NULL THEN
    RETURN true;
  END IF;

  -- Redemption holds the invitation row before changing its grant. Use the same lock order here.
  SELECT ARRAY(
    SELECT pending.invitation_id FROM crossclause.project_invitation AS pending
    WHERE pending.organisation_id = target_organisation AND pending.project_id = target_project
      AND pending.recipient_email = target_email AND pending.accepted_at IS NULL
      AND pending.revoked_at IS NULL AND pending.expires_at > clock_timestamp()
    ORDER BY pending.invitation_id FOR UPDATE
  ) INTO invitations_to_revoke;

  SELECT access.revoked_at INTO previous_revocation FROM crossclause.project_grant AS access
  WHERE access.organisation_id = target_organisation AND access.project_id = target_project
    AND access.account_id = recipient AND extract(epoch FROM access.granted_at)::text = expected_grant
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  IF previous_revocation IS NOT NULL THEN
    RETURN true;
  END IF;

  UPDATE crossclause.project_invitation AS pending SET revoked_at = clock_timestamp()
    WHERE pending.invitation_id = ANY(invitations_to_revoke);
  UPDATE crossclause.project_grant AS access SET revoked_at = greatest(clock_timestamp(), access.granted_at)
    WHERE access.organisation_id = target_organisation AND access.project_id = target_project
      AND access.account_id = recipient AND extract(epoch FROM access.granted_at)::text = expected_grant
      AND access.revoked_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'The project grant could not be revoked';
  END IF;
  RETURN true;
END;
$revoke$;

REVOKE ALL ON FUNCTION crossclause.list_project_access(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION crossclause.revoke_project_access(uuid, uuid, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION crossclause.list_project_access(uuid, uuid) TO crossclause_app;
GRANT EXECUTE ON FUNCTION crossclause.revoke_project_access(uuid, uuid, uuid, text) TO crossclause_app;
