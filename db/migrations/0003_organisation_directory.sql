-- SPDX-License-Identifier: AGPL-3.0-only
-- The directory function runs as the schema owner. These read policies keep
-- its view scoped to the current authenticated actor even with FORCE RLS.
CREATE POLICY account_directory_read ON crossclause.account FOR SELECT TO crossclause_migrator
  USING (
    account_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
    AND auth_user_id = account_id
  );

CREATE POLICY membership_directory_read ON crossclause.membership FOR SELECT TO crossclause_migrator
  USING (
    revoked_at IS NULL
    AND account_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
  );

CREATE POLICY organisation_directory_read ON crossclause.organisation FOR SELECT TO crossclause_migrator
  USING (EXISTS (
    SELECT FROM crossclause.membership AS membership
    WHERE membership.organisation_id = organisation.organisation_id
  ));

CREATE FUNCTION crossclause.visible_organisations()
  RETURNS TABLE (id uuid, name text, isolated boolean, role text)
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path = pg_catalog
AS $directory$
  SELECT organisation.organisation_id, organisation.name, organisation.isolated, membership.permission_role
  FROM crossclause.organisation AS organisation
  JOIN crossclause.membership AS membership USING (organisation_id)
  JOIN crossclause.account AS actor USING (account_id)
  WHERE actor.account_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
    AND actor.auth_user_id = actor.account_id AND membership.revoked_at IS NULL
$directory$;

REVOKE ALL ON FUNCTION crossclause.visible_organisations() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION crossclause.visible_organisations() TO crossclause_app;
