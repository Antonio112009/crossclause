-- SPDX-License-Identifier: AGPL-3.0-only
CREATE TABLE crossclause.letterhead_logo (
  organisation_id uuid NOT NULL,
  sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  png bytea NOT NULL CHECK (octet_length(png) BETWEEN 33 AND 262144),
  width integer NOT NULL CHECK (width BETWEEN 1 AND 1024),
  height integer NOT NULL CHECK (height BETWEEN 1 AND 1024),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organisation_id, sha256),
  FOREIGN KEY (organisation_id, created_by) REFERENCES crossclause.membership
);

ALTER TABLE crossclause.letterhead_version
  ADD COLUMN logo_sha256 text,
  ADD FOREIGN KEY (organisation_id, logo_sha256)
    REFERENCES crossclause.letterhead_logo DEFERRABLE INITIALLY DEFERRED;

CREATE INDEX letterhead_version_logo ON crossclause.letterhead_version (organisation_id, logo_sha256)
  WHERE logo_sha256 IS NOT NULL;
CREATE INDEX contract_revision_letterhead_logo ON crossclause.contract_revision
  (organisation_id, (letterhead->>'logoSha256')) WHERE letterhead ? 'logoSha256';

ALTER TABLE crossclause.letterhead_logo ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.letterhead_logo FORCE ROW LEVEL SECURITY;

CREATE POLICY letterhead_logo_read ON crossclause.letterhead_logo FOR SELECT TO crossclause_app
  USING (
    organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
    AND (
      EXISTS (
        SELECT FROM crossclause.membership AS owner
        WHERE owner.organisation_id = letterhead_logo.organisation_id AND owner.permission_role = 'owner'
          AND owner.account_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
          AND owner.revoked_at IS NULL
      )
      OR EXISTS (
        SELECT FROM crossclause.letterhead_version AS version
        WHERE (version.organisation_id, version.logo_sha256) = (letterhead_logo.organisation_id, letterhead_logo.sha256)
      )
      OR EXISTS (
        SELECT FROM crossclause.contract_revision AS revision
        WHERE revision.organisation_id = letterhead_logo.organisation_id
          AND revision.letterhead ? 'logoSha256'
          AND revision.letterhead->>'logoSha256' = letterhead_logo.sha256
      )
    )
  );

CREATE POLICY letterhead_logo_create_owner ON crossclause.letterhead_logo FOR INSERT TO crossclause_app
  WITH CHECK (
    organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
    AND created_by = nullif(current_setting('crossclause.actor_id', true), '')::uuid
    AND EXISTS (
      SELECT FROM crossclause.membership AS owner
      WHERE owner.organisation_id = letterhead_logo.organisation_id
        AND owner.account_id = letterhead_logo.created_by AND owner.permission_role = 'owner'
        AND owner.revoked_at IS NULL
    )
  );

GRANT SELECT ON crossclause.letterhead_logo TO crossclause_app;
GRANT INSERT (organisation_id, sha256, png, width, height, created_by)
  ON crossclause.letterhead_logo TO crossclause_app;
GRANT INSERT (logo_sha256) ON crossclause.letterhead_version TO crossclause_app;
