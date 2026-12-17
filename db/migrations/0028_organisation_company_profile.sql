-- SPDX-License-Identifier: AGPL-3.0-only
CREATE TABLE crossclause.company_profile_version (
  organisation_id uuid NOT NULL,
  version integer NOT NULL CHECK (version > 0),
  request_id uuid NOT NULL,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  legal_name text NOT NULL CHECK (char_length(legal_name) <= 200),
  trading_name text NOT NULL CHECK (char_length(trading_name) <= 200),
  registration_country text NOT NULL CHECK (char_length(registration_country) <= 100),
  registration_number text NOT NULL CHECK (char_length(registration_number) <= 80),
  tax_identifier text NOT NULL CHECK (char_length(tax_identifier) <= 80),
  registered_address text NOT NULL CHECK (char_length(registered_address) <= 800),
  PRIMARY KEY (organisation_id, version),
  UNIQUE (organisation_id, request_id),
  FOREIGN KEY (organisation_id, created_by) REFERENCES crossclause.membership
);

ALTER TABLE crossclause.company_profile_version ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.company_profile_version FORCE ROW LEVEL SECURITY;

CREATE POLICY company_profile_owner_read ON crossclause.company_profile_version FOR SELECT TO crossclause_app
  USING (
    organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
    AND EXISTS (
      SELECT FROM crossclause.membership AS owner
      WHERE owner.organisation_id = company_profile_version.organisation_id
        AND owner.account_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
        AND owner.permission_role = 'owner' AND owner.revoked_at IS NULL
    )
  );

CREATE POLICY company_profile_owner_append ON crossclause.company_profile_version FOR INSERT TO crossclause_app
  WITH CHECK (
    organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
    AND created_by = nullif(current_setting('crossclause.actor_id', true), '')::uuid
    AND EXISTS (
      SELECT FROM crossclause.membership AS owner
      WHERE owner.organisation_id = company_profile_version.organisation_id
        AND owner.account_id = company_profile_version.created_by
        AND owner.permission_role = 'owner' AND owner.revoked_at IS NULL
    )
  );

GRANT SELECT ON crossclause.company_profile_version TO crossclause_app;
GRANT INSERT (organisation_id, version, request_id, created_by, legal_name, trading_name, registration_country,
  registration_number, tax_identifier, registered_address)
  ON crossclause.company_profile_version TO crossclause_app;
