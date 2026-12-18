-- SPDX-License-Identifier: AGPL-3.0-only
ALTER TABLE crossclause.organisation_client
  ADD COLUMN name_version integer NOT NULL DEFAULT 1 CHECK (name_version > 0);

CREATE POLICY organisation_client_rename_owner ON crossclause.organisation_client
  FOR UPDATE TO crossclause_app
  USING (EXISTS (
    SELECT FROM crossclause.membership AS owner
    WHERE owner.organisation_id = organisation_client.organisation_id
      AND owner.permission_role = 'owner' AND owner.revoked_at IS NULL
  ));
GRANT UPDATE (name, name_version) ON crossclause.organisation_client TO crossclause_app;

CREATE TABLE crossclause.organisation_client_name_change (
  organisation_id uuid NOT NULL,
  client_id uuid NOT NULL,
  version integer NOT NULL CHECK (version > 1),
  request_id uuid NOT NULL,
  actor_id uuid NOT NULL,
  actor_name text NOT NULL,
  previous_name text NOT NULL CHECK (char_length(btrim(previous_name)) BETWEEN 1 AND 200),
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 200 AND name <> previous_name),
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organisation_id, client_id, version),
  UNIQUE (organisation_id, client_id, request_id),
  FOREIGN KEY (organisation_id, client_id) REFERENCES crossclause.organisation_client,
  FOREIGN KEY (organisation_id, actor_id) REFERENCES crossclause.membership
);

ALTER TABLE crossclause.organisation_client_name_change ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.organisation_client_name_change FORCE ROW LEVEL SECURITY;
CREATE POLICY organisation_client_name_change_owner_read ON crossclause.organisation_client_name_change
  FOR SELECT TO crossclause_app
  USING (EXISTS (
    SELECT FROM crossclause.membership AS owner
    WHERE owner.organisation_id = organisation_client_name_change.organisation_id
      AND owner.permission_role = 'owner' AND owner.revoked_at IS NULL
  ));
CREATE POLICY organisation_client_name_change_owner_append ON crossclause.organisation_client_name_change
  FOR INSERT TO crossclause_app
  WITH CHECK (
    actor_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
    AND EXISTS (
      SELECT FROM crossclause.membership AS owner
      WHERE owner.organisation_id = organisation_client_name_change.organisation_id
        AND owner.permission_role = 'owner' AND owner.revoked_at IS NULL
    )
  );
GRANT SELECT ON crossclause.organisation_client_name_change TO crossclause_app;
GRANT INSERT (organisation_id, client_id, version, request_id, actor_id, actor_name, previous_name, name)
  ON crossclause.organisation_client_name_change TO crossclause_app;
