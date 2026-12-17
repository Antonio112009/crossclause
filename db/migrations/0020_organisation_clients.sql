-- SPDX-License-Identifier: AGPL-3.0-only
CREATE TABLE crossclause.organisation_client (
  organisation_id uuid NOT NULL REFERENCES crossclause.organisation,
  client_id uuid NOT NULL,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 200),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organisation_id, client_id),
  FOREIGN KEY (organisation_id, created_by) REFERENCES crossclause.membership
);

CREATE TABLE crossclause.project_client (
  organisation_id uuid NOT NULL,
  project_id uuid NOT NULL,
  client_id uuid NOT NULL,
  linked_by uuid NOT NULL,
  linked_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organisation_id, project_id, client_id),
  FOREIGN KEY (organisation_id, project_id) REFERENCES crossclause.project,
  FOREIGN KEY (organisation_id, client_id) REFERENCES crossclause.organisation_client,
  FOREIGN KEY (organisation_id, linked_by) REFERENCES crossclause.membership
);

CREATE INDEX project_client_by_client ON crossclause.project_client (organisation_id, client_id, project_id);

ALTER TABLE crossclause.organisation_client ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.organisation_client FORCE ROW LEVEL SECURITY;
ALTER TABLE crossclause.project_client ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.project_client FORCE ROW LEVEL SECURITY;

CREATE POLICY project_client_read_in_project ON crossclause.project_client FOR SELECT TO crossclause_app
  USING (EXISTS (
    SELECT FROM crossclause.project AS p
    WHERE (p.organisation_id, p.project_id) = (project_client.organisation_id, project_client.project_id)
  ));

CREATE POLICY organisation_client_read_in_scope ON crossclause.organisation_client FOR SELECT TO crossclause_app
  USING (
    EXISTS (
      SELECT FROM crossclause.membership AS m
      WHERE m.organisation_id = organisation_client.organisation_id AND m.permission_role = 'owner'
    ) OR EXISTS (
      SELECT FROM crossclause.project_client AS pc
      WHERE (pc.organisation_id, pc.client_id) = (organisation_client.organisation_id, organisation_client.client_id)
    )
  );

CREATE POLICY organisation_client_create_owner ON crossclause.organisation_client FOR INSERT TO crossclause_app
  WITH CHECK (
    created_by = nullif(current_setting('crossclause.actor_id', true), '')::uuid
    AND EXISTS (
      SELECT FROM crossclause.membership AS m
      WHERE m.organisation_id = organisation_client.organisation_id AND m.permission_role = 'owner'
    )
  );

CREATE POLICY project_client_link_owner ON crossclause.project_client FOR INSERT TO crossclause_app
  WITH CHECK (
    linked_by = nullif(current_setting('crossclause.actor_id', true), '')::uuid
    AND EXISTS (
      SELECT FROM crossclause.membership AS m
      WHERE m.organisation_id = project_client.organisation_id AND m.permission_role = 'owner'
    )
  );

GRANT SELECT ON crossclause.organisation_client, crossclause.project_client TO crossclause_app;
GRANT INSERT (organisation_id, client_id, name, created_by) ON crossclause.organisation_client TO crossclause_app;
GRANT INSERT (organisation_id, project_id, client_id, linked_by) ON crossclause.project_client TO crossclause_app;
