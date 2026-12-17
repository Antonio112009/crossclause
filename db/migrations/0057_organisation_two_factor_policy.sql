-- SPDX-License-Identifier: AGPL-3.0-only
ALTER TABLE crossclause.organisation
  ADD COLUMN two_factor_required boolean NOT NULL DEFAULT true,
  ADD COLUMN two_factor_version integer NOT NULL DEFAULT 1 CHECK (two_factor_version > 0);

CREATE FUNCTION crossclause.visible_organisations(factor_confirmed boolean)
  RETURNS TABLE (id uuid, name text, isolated boolean, role text)
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path = pg_catalog
AS $directory$
  SELECT directory.id, directory.name, directory.isolated, directory.role
  FROM crossclause.visible_organisations() AS directory
  JOIN crossclause.organisation AS organisation ON organisation.organisation_id = directory.id
  WHERE factor_confirmed OR NOT organisation.two_factor_required
$directory$;
REVOKE ALL ON FUNCTION crossclause.visible_organisations(boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION crossclause.visible_organisations(boolean) TO crossclause_app;

CREATE FUNCTION crossclause.create_isolated_organisation(new_id uuid, new_name text, factor_required boolean)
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
    INSERT INTO crossclause.organisation (organisation_id, name, two_factor_required) VALUES (new_id, new_name, factor_required);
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
      AND organisation.two_factor_required = factor_required
      AND membership.account_id = actor_id AND membership.permission_role = 'owner' AND membership.revoked_at IS NULL;
END;
$create$;
REVOKE ALL ON FUNCTION crossclause.create_isolated_organisation(uuid, text, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION crossclause.create_isolated_organisation(uuid, text, boolean) TO crossclause_app;

CREATE OR REPLACE FUNCTION crossclause.create_isolated_organisation(new_id uuid, new_name text)
  RETURNS TABLE (id uuid, name text, isolated boolean, role text)
  LANGUAGE sql
  SECURITY DEFINER
  SET search_path = pg_catalog
AS $create$
  SELECT * FROM crossclause.create_isolated_organisation(new_id, new_name, true)
$create$;

CREATE TABLE crossclause.organisation_two_factor_event (
  organisation_id uuid NOT NULL,
  version integer NOT NULL CHECK (version > 1),
  author_id uuid NOT NULL,
  previous_required boolean NOT NULL,
  required boolean NOT NULL CHECK (required <> previous_required),
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organisation_id, version),
  FOREIGN KEY (organisation_id, author_id) REFERENCES crossclause.membership
);
ALTER TABLE crossclause.organisation_two_factor_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.organisation_two_factor_event FORCE ROW LEVEL SECURITY;
CREATE POLICY organisation_two_factor_event_record ON crossclause.organisation_two_factor_event FOR INSERT TO crossclause_migrator
  WITH CHECK (
    organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
    AND author_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
  );
CREATE POLICY organisation_two_factor_event_owner ON crossclause.organisation_two_factor_event FOR SELECT TO crossclause_app
  USING (EXISTS (SELECT FROM crossclause.membership AS owner
    WHERE owner.organisation_id = organisation_two_factor_event.organisation_id
      AND owner.permission_role = 'owner' AND owner.revoked_at IS NULL));
GRANT SELECT ON crossclause.organisation_two_factor_event TO crossclause_app;
GRANT UPDATE (two_factor_required, two_factor_version) ON crossclause.organisation TO crossclause_app;

CREATE FUNCTION crossclause.audit_organisation_two_factor()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = pg_catalog
AS $audit$
BEGIN
  IF NEW.two_factor_required = OLD.two_factor_required AND NEW.two_factor_version = OLD.two_factor_version THEN
    RETURN NEW;
  END IF;
  IF NEW.two_factor_required = OLD.two_factor_required OR NEW.two_factor_version <> OLD.two_factor_version + 1 THEN
    RAISE EXCEPTION 'Invalid two-factor policy change' USING ERRCODE = '23514';
  END IF;
  INSERT INTO crossclause.organisation_two_factor_event (organisation_id, version, author_id, previous_required, required)
    VALUES (NEW.organisation_id, NEW.two_factor_version, nullif(current_setting('crossclause.actor_id', true), '')::uuid,
      OLD.two_factor_required, NEW.two_factor_required);
  RETURN NEW;
END;
$audit$;
REVOKE ALL ON FUNCTION crossclause.audit_organisation_two_factor() FROM PUBLIC;
CREATE TRIGGER organisation_two_factor_audit AFTER UPDATE OF two_factor_required, two_factor_version ON crossclause.organisation
  FOR EACH ROW EXECUTE FUNCTION crossclause.audit_organisation_two_factor();
