-- SPDX-License-Identifier: AGPL-3.0-only
CREATE TABLE crossclause.project (
  organisation_id uuid NOT NULL REFERENCES crossclause.organisation,
  project_id uuid NOT NULL,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 160),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organisation_id, project_id),
  FOREIGN KEY (organisation_id, created_by) REFERENCES crossclause.membership
);

CREATE TABLE crossclause.project_grant (
  organisation_id uuid NOT NULL,
  project_id uuid NOT NULL,
  account_id uuid NOT NULL,
  granted_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz CHECK (revoked_at IS NULL OR revoked_at >= granted_at),
  PRIMARY KEY (organisation_id, project_id, account_id),
  FOREIGN KEY (organisation_id, project_id) REFERENCES crossclause.project,
  FOREIGN KEY (organisation_id, account_id) REFERENCES crossclause.membership
);

ALTER TABLE crossclause.project ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.project FORCE ROW LEVEL SECURITY;
ALTER TABLE crossclause.project_grant ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.project_grant FORCE ROW LEVEL SECURITY;

CREATE POLICY project_grant_read_self ON crossclause.project_grant FOR SELECT TO crossclause_app
  USING (
    revoked_at IS NULL
    AND EXISTS (
      SELECT FROM crossclause.membership AS membership
      WHERE membership.organisation_id = project_grant.organisation_id
        AND membership.account_id = project_grant.account_id
    )
  );

CREATE POLICY project_read_owner_or_grantee ON crossclause.project FOR SELECT TO crossclause_app
  USING (
    EXISTS (
      SELECT FROM crossclause.membership AS membership
      WHERE membership.organisation_id = project.organisation_id AND membership.permission_role = 'owner'
    )
    OR EXISTS (
      SELECT FROM crossclause.project_grant AS grant_row
      WHERE grant_row.organisation_id = project.organisation_id AND grant_row.project_id = project.project_id
    )
  );

CREATE POLICY project_create_owner ON crossclause.project FOR INSERT TO crossclause_app
  WITH CHECK (
    EXISTS (
      SELECT FROM crossclause.membership AS membership
      WHERE membership.organisation_id = project.organisation_id
        AND membership.account_id = project.created_by
        AND membership.permission_role = 'owner'
    )
  );

GRANT SELECT ON crossclause.project, crossclause.project_grant TO crossclause_app;
GRANT INSERT (organisation_id, project_id, name, created_by) ON crossclause.project TO crossclause_app;
