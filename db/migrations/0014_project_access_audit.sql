-- SPDX-License-Identifier: AGPL-3.0-only
CREATE TABLE crossclause.project_access_event (
  event_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  organisation_id uuid NOT NULL,
  project_id uuid NOT NULL,
  actor_id uuid NOT NULL,
  actor_name text NOT NULL,
  operation text NOT NULL CHECK (operation IN ('invited', 'accepted', 'invitation_revoked', 'access_removed')),
  resource_id uuid NOT NULL,
  request_ref text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX project_access_event_timeline
  ON crossclause.project_access_event (organisation_id, project_id, event_id DESC);
ALTER TABLE crossclause.project_access_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.project_access_event FORCE ROW LEVEL SECURITY;

CREATE POLICY project_access_event_owner_read ON crossclause.project_access_event FOR SELECT TO crossclause_app
  USING (EXISTS (
    SELECT FROM crossclause.membership AS owner
    WHERE owner.organisation_id = project_access_event.organisation_id
      AND owner.account_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
      AND owner.permission_role = 'owner' AND owner.revoked_at IS NULL
  ));
CREATE POLICY project_access_event_actor_write ON crossclause.project_access_event FOR INSERT TO crossclause_migrator
  WITH CHECK (
    organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
    AND actor_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
  );
GRANT SELECT ON crossclause.project_access_event TO crossclause_app;

CREATE FUNCTION crossclause.write_project_access_event(target_organisation uuid, target_project uuid,
  event_operation text, event_resource uuid, event_request text)
  RETURNS void
  LANGUAGE plpgsql
  SET search_path = pg_catalog, pg_temp
AS $audit$
DECLARE
  current_actor uuid := nullif(current_setting('crossclause.actor_id', true), '')::uuid;
BEGIN
  IF current_actor IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO crossclause.project_access_event
    (organisation_id, project_id, actor_id, actor_name, operation, resource_id, request_ref)
  SELECT target_organisation, target_project, actor.account_id, actor.display_name, event_operation, event_resource, event_request
  FROM crossclause.account AS actor
  WHERE actor.account_id = current_actor;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Cannot attribute the project access event';
  END IF;
END;
$audit$;

CREATE FUNCTION crossclause.audit_project_invitation()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
AS $invitation_audit$
DECLARE
  action text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    action := 'invited';
  ELSIF OLD.accepted_at IS NULL AND NEW.accepted_at IS NOT NULL THEN
    action := 'accepted';
  ELSIF OLD.revoked_at IS NULL AND NEW.revoked_at IS NOT NULL THEN
    action := 'invitation_revoked';
  ELSE
    RETURN NULL;
  END IF;
  PERFORM crossclause.write_project_access_event(NEW.organisation_id, NEW.project_id,
    action, NEW.invitation_id, NEW.invitation_id::text);
  RETURN NULL;
END;
$invitation_audit$;

CREATE FUNCTION crossclause.audit_project_grant()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
AS $grant_audit$
BEGIN
  PERFORM crossclause.write_project_access_event(NEW.organisation_id, NEW.project_id,
    'access_removed', NEW.account_id, NEW.account_id::text || '/' || extract(epoch FROM NEW.granted_at)::text);
  RETURN NULL;
END;
$grant_audit$;

REVOKE ALL ON FUNCTION crossclause.write_project_access_event(uuid, uuid, text, uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION crossclause.audit_project_invitation() FROM PUBLIC;
REVOKE ALL ON FUNCTION crossclause.audit_project_grant() FROM PUBLIC;

CREATE TRIGGER project_invitation_audit
  AFTER INSERT OR UPDATE OF accepted_at, revoked_at ON crossclause.project_invitation
  FOR EACH ROW EXECUTE FUNCTION crossclause.audit_project_invitation();

CREATE TRIGGER project_grant_revocation_audit
  AFTER UPDATE OF revoked_at ON crossclause.project_grant
  FOR EACH ROW WHEN (OLD.revoked_at IS NULL AND NEW.revoked_at IS NOT NULL)
  EXECUTE FUNCTION crossclause.audit_project_grant();
