-- SPDX-License-Identifier: AGPL-3.0-only
-- A playbook belongs to its author in one organisation. Access to an
-- editable agreement supplies the client directory context for each use.
CREATE TABLE crossclause.agent_playbook (
  organisation_id uuid NOT NULL,
  actor_id uuid NOT NULL DEFAULT nullif(current_setting('crossclause.actor_id', true), '')::uuid,
  playbook_id uuid NOT NULL,
  client_id uuid,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  sealed bytea CHECK (octet_length(sealed) BETWEEN 32 AND 131072),
  CHECK (sealed IS NOT NULL OR client_id IS NULL),
  PRIMARY KEY (organisation_id, actor_id, playbook_id),
  FOREIGN KEY (organisation_id, actor_id) REFERENCES crossclause.membership,
  FOREIGN KEY (organisation_id, client_id) REFERENCES crossclause.organisation_client
);

ALTER TABLE crossclause.agent_playbook ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.agent_playbook FORCE ROW LEVEL SECURITY;
CREATE POLICY playbook_private ON crossclause.agent_playbook FOR ALL TO crossclause_app
  USING (
    organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
    AND actor_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
    AND EXISTS (
      SELECT FROM crossclause.contract c
      WHERE c.organisation_id = agent_playbook.organisation_id
        AND c.project_id = nullif(current_setting('crossclause.playbook_project_id', true), '')::uuid
        AND c.contract_id = nullif(current_setting('crossclause.playbook_contract_id', true), '')::uuid
        AND crossclause.can_edit_project(c.organisation_id, c.project_id)
        AND (agent_playbook.client_id IS NULL OR EXISTS (
          SELECT FROM crossclause.project_client pc
          WHERE (pc.organisation_id, pc.project_id, pc.client_id) =
                (c.organisation_id, c.project_id, agent_playbook.client_id)
        ))
    )
  );

-- Deletion clears the encrypted content and client association, retaining
-- only an unusable identity to fence late retries of the original create.
CREATE FUNCTION crossclause.advance_agent_playbook() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $advance$
BEGIN
  IF OLD.sealed IS NULL THEN RETURN NULL; END IF;
  NEW.version := OLD.version + 1;
  NEW.updated_at := clock_timestamp();
  RETURN NEW;
END
$advance$;
REVOKE ALL ON FUNCTION crossclause.advance_agent_playbook() FROM PUBLIC;
CREATE TRIGGER advance_agent_playbook BEFORE UPDATE ON crossclause.agent_playbook
  FOR EACH ROW EXECUTE FUNCTION crossclause.advance_agent_playbook();

GRANT SELECT ON crossclause.agent_playbook TO crossclause_app;
GRANT INSERT (organisation_id, playbook_id, client_id, sealed) ON crossclause.agent_playbook TO crossclause_app;
GRANT UPDATE (client_id, sealed) ON crossclause.agent_playbook TO crossclause_app;
