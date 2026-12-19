-- SPDX-License-Identifier: AGPL-3.0-only
CREATE TABLE crossclause.client_name_copy (
  organisation_id uuid NOT NULL,
  client_id uuid NOT NULL,
  source_organisation_id uuid NOT NULL CHECK (source_organisation_id <> organisation_id),
  source_client_id uuid NOT NULL,
  source_name_version integer NOT NULL CHECK (source_name_version > 0),
  source_isolation_version integer NOT NULL CHECK (source_isolation_version > 0),
  destination_isolation_version integer NOT NULL CHECK (destination_isolation_version > 0),
  actor_id uuid NOT NULL,
  actor_name text NOT NULL,
  copied_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organisation_id, client_id),
  FOREIGN KEY (organisation_id, client_id) REFERENCES crossclause.organisation_client,
  FOREIGN KEY (organisation_id, actor_id) REFERENCES crossclause.membership
);

ALTER TABLE crossclause.client_name_copy ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.client_name_copy FORCE ROW LEVEL SECURITY;

CREATE POLICY client_name_copy_owner_read ON crossclause.client_name_copy FOR SELECT TO crossclause_app
  USING (
    organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
    AND EXISTS (
      SELECT FROM crossclause.membership AS owner
      WHERE owner.organisation_id = client_name_copy.organisation_id
        AND owner.account_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
        AND owner.permission_role = 'owner' AND owner.revoked_at IS NULL
    )
  );

CREATE POLICY client_name_copy_owner_append ON crossclause.client_name_copy FOR INSERT TO crossclause_app
  WITH CHECK (
    organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
    AND actor_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
    AND EXISTS (
      SELECT FROM crossclause.membership AS owner
      WHERE owner.organisation_id = client_name_copy.organisation_id
        AND owner.account_id = client_name_copy.actor_id
        AND owner.permission_role = 'owner' AND owner.revoked_at IS NULL
    )
  );

GRANT SELECT, INSERT (organisation_id, client_id, source_organisation_id, source_client_id, source_name_version,
  source_isolation_version, destination_isolation_version, actor_id, actor_name) ON crossclause.client_name_copy TO crossclause_app;
