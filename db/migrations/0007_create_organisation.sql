-- SPDX-License-Identifier: AGPL-3.0-only
CREATE POLICY organisation_create_isolated ON crossclause.organisation FOR INSERT TO crossclause_migrator
  WITH CHECK (
    isolated AND organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
  );

CREATE POLICY membership_create_organisation_owner ON crossclause.membership FOR INSERT TO crossclause_migrator
  WITH CHECK (
    permission_role = 'owner' AND revoked_at IS NULL
    AND organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
    AND account_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
  );

CREATE FUNCTION crossclause.create_isolated_organisation(new_id uuid, new_name text)
  RETURNS TABLE (id uuid, name text, isolated boolean, role text)
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = pg_catalog
AS $create$
DECLARE
  actor_id uuid := nullif(current_setting('crossclause.actor_id', true), '')::uuid;
  failed_constraint text;
BEGIN
  IF new_id IS DISTINCT FROM nullif(current_setting('crossclause.organisation_id', true), '')::uuid
    OR NOT EXISTS (
      SELECT FROM crossclause.account AS actor
      WHERE actor.account_id = actor_id AND actor.auth_user_id = actor_id
    )
  THEN
    RETURN;
  END IF;

  BEGIN
    INSERT INTO crossclause.organisation (organisation_id, name) VALUES (new_id, new_name);
    INSERT INTO crossclause.membership (organisation_id, account_id, permission_role)
      VALUES (new_id, actor_id, 'owner');
  EXCEPTION WHEN unique_violation THEN
    GET STACKED DIAGNOSTICS failed_constraint = CONSTRAINT_NAME;
    IF failed_constraint IS DISTINCT FROM 'organisation_pkey' THEN
      RAISE;
    END IF;
  END;

  RETURN QUERY
    SELECT organisation.organisation_id, organisation.name, organisation.isolated, membership.permission_role
    FROM crossclause.organisation AS organisation
    JOIN crossclause.membership AS membership USING (organisation_id)
    WHERE organisation.organisation_id = new_id AND organisation.name = new_name
      AND membership.account_id = actor_id AND membership.permission_role = 'owner';
END;
$create$;

REVOKE ALL ON FUNCTION crossclause.create_isolated_organisation(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION crossclause.create_isolated_organisation(uuid, text) TO crossclause_app;
