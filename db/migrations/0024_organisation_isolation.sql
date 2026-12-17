-- SPDX-License-Identifier: AGPL-3.0-only
ALTER TABLE crossclause.organisation
  ADD COLUMN isolation_version integer NOT NULL DEFAULT 1 CHECK (isolation_version > 0);

CREATE POLICY organisation_isolation_owner ON crossclause.organisation FOR UPDATE TO crossclause_app
  USING (
    organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
    AND EXISTS (
      SELECT FROM crossclause.membership AS owner
      WHERE owner.organisation_id = organisation.organisation_id AND owner.permission_role = 'owner'
    )
  );

GRANT UPDATE (isolated, isolation_version) ON crossclause.organisation TO crossclause_app;

CREATE TABLE crossclause.organisation_isolation_event (
  organisation_id uuid NOT NULL,
  version integer NOT NULL CHECK (version > 1),
  author_id uuid NOT NULL,
  previous_isolated boolean NOT NULL,
  isolated boolean NOT NULL CHECK (isolated <> previous_isolated),
  changed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organisation_id, version),
  FOREIGN KEY (organisation_id, author_id) REFERENCES crossclause.membership
);

ALTER TABLE crossclause.organisation_isolation_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.organisation_isolation_event FORCE ROW LEVEL SECURITY;

CREATE POLICY organisation_isolation_audit_insert ON crossclause.organisation_isolation_event
  FOR INSERT TO crossclause_migrator
  WITH CHECK (
    organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
    AND author_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
  );

CREATE POLICY organisation_isolation_audit_owner ON crossclause.organisation_isolation_event
  FOR SELECT TO crossclause_app USING (EXISTS (
    SELECT FROM crossclause.membership AS owner
    WHERE owner.organisation_id = organisation_isolation_event.organisation_id AND owner.permission_role = 'owner'
  ));

GRANT SELECT ON crossclause.organisation_isolation_event TO crossclause_app;

CREATE FUNCTION crossclause.audit_organisation_isolation()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = pg_catalog
AS $isolation$
BEGIN
  IF NEW.isolated = OLD.isolated AND NEW.isolation_version = OLD.isolation_version THEN
    RETURN NEW;
  END IF;
  IF NEW.isolated = OLD.isolated OR NEW.isolation_version <> OLD.isolation_version + 1 THEN
    RAISE EXCEPTION 'Invalid isolation change' USING ERRCODE = 'check_violation';
  END IF;

  INSERT INTO crossclause.organisation_isolation_event (organisation_id, version, author_id, previous_isolated, isolated)
  VALUES (OLD.organisation_id, NEW.isolation_version, nullif(current_setting('crossclause.actor_id', true), '')::uuid,
    OLD.isolated, NEW.isolated);
  RETURN NEW;
END
$isolation$;

REVOKE ALL ON FUNCTION crossclause.audit_organisation_isolation() FROM PUBLIC;

CREATE TRIGGER organisation_isolation_audit
  AFTER UPDATE OF isolated, isolation_version ON crossclause.organisation
  FOR EACH ROW EXECUTE FUNCTION crossclause.audit_organisation_isolation();
