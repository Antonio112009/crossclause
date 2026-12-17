-- SPDX-License-Identifier: AGPL-3.0-only
CREATE TABLE crossclause.account (
  account_id uuid PRIMARY KEY,
  display_name text NOT NULL CHECK (char_length(btrim(display_name)) BETWEEN 1 AND 160),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE crossclause.organisation (
  organisation_id uuid PRIMARY KEY,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 200),
  isolated boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE crossclause.membership (
  organisation_id uuid NOT NULL REFERENCES crossclause.organisation,
  account_id uuid NOT NULL REFERENCES crossclause.account,
  permission_role text NOT NULL CHECK (permission_role IN ('owner', 'editor', 'reviewer', 'reader')),
  joined_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz CHECK (revoked_at IS NULL OR revoked_at >= joined_at),
  PRIMARY KEY (organisation_id, account_id)
);

CREATE INDEX membership_active_account_idx ON crossclause.membership (account_id, organisation_id)
  WHERE revoked_at IS NULL;

ALTER TABLE crossclause.account ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.account FORCE ROW LEVEL SECURITY;
ALTER TABLE crossclause.organisation ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.organisation FORCE ROW LEVEL SECURITY;
ALTER TABLE crossclause.membership ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.membership FORCE ROW LEVEL SECURITY;

CREATE POLICY account_read_self ON crossclause.account FOR SELECT TO crossclause_app
  USING (account_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid);

CREATE POLICY membership_read_active_self ON crossclause.membership FOR SELECT TO crossclause_app
  USING (
    revoked_at IS NULL
    AND account_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
    AND organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
  );

CREATE POLICY organisation_read_member ON crossclause.organisation FOR SELECT TO crossclause_app
  USING (
    organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
    AND EXISTS (
      SELECT FROM crossclause.membership AS membership
      WHERE membership.organisation_id = organisation.organisation_id
    )
  );

GRANT USAGE ON SCHEMA crossclause TO crossclause_app;
GRANT SELECT ON crossclause.account, crossclause.organisation, crossclause.membership TO crossclause_app;
