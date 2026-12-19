-- SPDX-License-Identifier: AGPL-3.0-only
ALTER TABLE crossclause.project_client
  ADD COLUMN association_id uuid NOT NULL DEFAULT gen_random_uuid();

CREATE TABLE crossclause.project_client_link_event (
  event_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  organisation_id uuid NOT NULL,
  project_id uuid NOT NULL,
  client_id uuid NOT NULL,
  client_name text NOT NULL,
  association_id uuid NOT NULL,
  request_id uuid NOT NULL,
  actor_id uuid NOT NULL,
  actor_name text NOT NULL,
  operation text NOT NULL CHECK (operation IN ('linked', 'unlinked')),
  changed boolean NOT NULL CHECK (changed OR operation = 'linked'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (organisation_id, project_id, request_id),
  FOREIGN KEY (organisation_id, project_id) REFERENCES crossclause.project,
  FOREIGN KEY (organisation_id, client_id) REFERENCES crossclause.organisation_client,
  FOREIGN KEY (organisation_id, actor_id) REFERENCES crossclause.membership
);

CREATE INDEX project_client_link_history
  ON crossclause.project_client_link_event (organisation_id, project_id, event_id DESC) WHERE changed;
ALTER TABLE crossclause.project_client_link_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.project_client_link_event FORCE ROW LEVEL SECURITY;

CREATE POLICY project_client_link_history_owner_read ON crossclause.project_client_link_event
  FOR SELECT TO crossclause_app USING (EXISTS (
    SELECT FROM crossclause.membership AS owner
    WHERE owner.organisation_id = project_client_link_event.organisation_id
      AND owner.account_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
      AND owner.permission_role = 'owner' AND owner.revoked_at IS NULL
  ));
CREATE POLICY project_client_link_history_definer_read ON crossclause.project_client_link_event
  FOR SELECT TO crossclause_migrator USING (crossclause.manages_project_access(organisation_id));
CREATE POLICY project_client_link_history_definer_append ON crossclause.project_client_link_event
  FOR INSERT TO crossclause_migrator WITH CHECK (
    crossclause.manages_project_access(organisation_id)
    AND crossclause.project_is_active(organisation_id, project_id)
    AND actor_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
  );
GRANT SELECT ON crossclause.project_client_link_event TO crossclause_app;

CREATE POLICY project_client_change_directory_read ON crossclause.organisation_client
  FOR SELECT TO crossclause_migrator USING (crossclause.manages_project_access(organisation_id));
CREATE POLICY project_client_change_link_read ON crossclause.project_client
  FOR SELECT TO crossclause_migrator USING (crossclause.manages_project_access(organisation_id));
CREATE POLICY project_client_change_link_append ON crossclause.project_client
  FOR INSERT TO crossclause_migrator WITH CHECK (
    crossclause.manages_project_access(organisation_id)
    AND crossclause.project_is_active(organisation_id, project_id)
    AND linked_by = nullif(current_setting('crossclause.actor_id', true), '')::uuid
  );
CREATE POLICY project_client_change_link_remove ON crossclause.project_client
  FOR DELETE TO crossclause_migrator USING (
    crossclause.manages_project_access(organisation_id)
    AND crossclause.project_is_active(organisation_id, project_id)
  );

CREATE FUNCTION crossclause.change_project_client_link(
  target_organisation uuid, target_project uuid, target_client uuid, change_request uuid, expected_link uuid
)
  RETURNS boolean
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
AS $link$
DECLARE
  current_actor uuid := nullif(current_setting('crossclause.actor_id', true), '')::uuid;
  recorded crossclause.project_client_link_event%ROWTYPE;
  initiator_name text;
  target_client_name text;
  association uuid;
  mutation text := CASE WHEN expected_link IS NULL THEN 'linked' ELSE 'unlinked' END;
  did_change boolean;
BEGIN
  IF crossclause.manages_project_access(target_organisation) IS NOT TRUE OR target_project IS NULL
    OR target_client IS NULL OR change_request IS NULL
  THEN
    RETURN false;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('project-client-link:' || target_organisation::text || ':' || target_project::text, 0));
  IF crossclause.manages_project_access(target_organisation) IS NOT TRUE
    OR crossclause.project_is_active(target_organisation, target_project) IS NOT TRUE
  THEN
    RETURN false;
  END IF;

  SELECT history.* INTO recorded FROM crossclause.project_client_link_event AS history
    WHERE history.organisation_id = target_organisation AND history.project_id = target_project
      AND history.request_id = change_request;
  IF FOUND THEN
    RETURN recorded.actor_id = current_actor AND recorded.client_id = target_client
      AND recorded.operation = mutation
      AND (expected_link IS NULL OR recorded.association_id = expected_link);
  END IF;

  SELECT client.name, actor.display_name INTO target_client_name, initiator_name
  FROM crossclause.organisation_client AS client
  JOIN crossclause.account AS actor ON actor.account_id = current_actor
  WHERE client.organisation_id = target_organisation AND client.client_id = target_client;
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  IF expected_link IS NULL THEN
    INSERT INTO crossclause.project_client (organisation_id, project_id, client_id, linked_by)
    VALUES (target_organisation, target_project, target_client, current_actor)
    ON CONFLICT (organisation_id, project_id, client_id) DO NOTHING
    RETURNING association_id INTO association;
    did_change := FOUND;
    IF NOT did_change THEN
      SELECT link.association_id INTO association FROM crossclause.project_client AS link
        WHERE link.organisation_id = target_organisation AND link.project_id = target_project AND link.client_id = target_client;
    END IF;
  ELSE
    DELETE FROM crossclause.project_client AS link
      WHERE link.organisation_id = target_organisation AND link.project_id = target_project AND link.client_id = target_client
        AND link.association_id = expected_link
      RETURNING link.association_id INTO association;
    did_change := FOUND;
  END IF;
  IF association IS NULL THEN
    RETURN false;
  END IF;

  INSERT INTO crossclause.project_client_link_event
    (organisation_id, project_id, client_id, client_name, association_id, request_id, actor_id, actor_name, operation, changed)
  VALUES (target_organisation, target_project, target_client, target_client_name, association, change_request, current_actor,
    initiator_name, mutation, did_change);
  RETURN true;
END;
$link$;

REVOKE ALL ON FUNCTION crossclause.change_project_client_link(uuid, uuid, uuid, uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION crossclause.change_project_client_link(uuid, uuid, uuid, uuid, uuid) TO crossclause_app;
