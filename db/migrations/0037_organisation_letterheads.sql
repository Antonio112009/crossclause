-- SPDX-License-Identifier: AGPL-3.0-only
CREATE TABLE crossclause.letterhead_version (
  organisation_id uuid NOT NULL,
  letterhead_id uuid NOT NULL,
  version integer NOT NULL CHECK (version > 0),
  request_id uuid NOT NULL,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),
  paper text NOT NULL CHECK (paper IN ('a4', 'letter')),
  margin integer NOT NULL CHECK (margin BETWEEN 15 AND 35),
  typeface text NOT NULL CHECK (typeface IN ('serif', 'sans')),
  colour text NOT NULL CHECK (colour ~ '^#[a-f0-9]{6}$'),
  heading text NOT NULL CHECK (char_length(heading) <= 120),
  PRIMARY KEY (organisation_id, letterhead_id, version),
  UNIQUE (organisation_id, request_id),
  FOREIGN KEY (organisation_id, created_by) REFERENCES crossclause.membership
);

ALTER TABLE crossclause.letterhead_version ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.letterhead_version FORCE ROW LEVEL SECURITY;

CREATE POLICY letterhead_owner_read ON crossclause.letterhead_version FOR SELECT TO crossclause_app
  USING (
    organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
    AND EXISTS (
      SELECT FROM crossclause.membership AS owner
      WHERE owner.organisation_id = letterhead_version.organisation_id
        AND owner.account_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
        AND owner.permission_role = 'owner' AND owner.revoked_at IS NULL
    )
  );

CREATE POLICY letterhead_owner_append ON crossclause.letterhead_version FOR INSERT TO crossclause_app
  WITH CHECK (
    organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
    AND created_by = nullif(current_setting('crossclause.actor_id', true), '')::uuid
    AND EXISTS (
      SELECT FROM crossclause.membership AS owner
      WHERE owner.organisation_id = letterhead_version.organisation_id
        AND owner.account_id = letterhead_version.created_by
        AND owner.permission_role = 'owner' AND owner.revoked_at IS NULL
    )
  );

GRANT SELECT ON crossclause.letterhead_version TO crossclause_app;
GRANT INSERT (organisation_id, letterhead_id, version, request_id, created_by, name, paper, margin, typeface, colour, heading)
  ON crossclause.letterhead_version TO crossclause_app;
