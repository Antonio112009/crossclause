-- SPDX-License-Identifier: AGPL-3.0-only
CREATE FUNCTION crossclause.list_organisation_members(target_organisation uuid)
  RETURNS TABLE (account_id uuid, display_name text, permission_role text, joined_at timestamptz)
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
AS $members$
  SELECT actor.account_id, actor.display_name, member.permission_role, member.joined_at
  FROM crossclause.membership AS member JOIN crossclause.account AS actor USING (account_id)
  WHERE member.organisation_id = target_organisation AND member.revoked_at IS NULL
    AND crossclause.manages_project_access(target_organisation)
  ORDER BY (member.permission_role = 'owner') DESC, actor.display_name, actor.account_id
$members$;

REVOKE ALL ON FUNCTION crossclause.list_organisation_members(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION crossclause.list_organisation_members(uuid) TO crossclause_app;
