-- SPDX-License-Identifier: AGPL-3.0-only
CREATE TABLE crossclause.project_preservation_hold_event (
  organisation_id uuid NOT NULL,
  project_id uuid NOT NULL,
  version integer NOT NULL CHECK (version > 0),
  previous_version integer GENERATED ALWAYS AS (nullif(version - 1, 0)) STORED,
  request_id uuid NOT NULL,
  active boolean NOT NULL CHECK (active = (version % 2 = 1)),
  reason text NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 1 AND 1000),
  recorded_by uuid NOT NULL,
  author_name text NOT NULL CHECK (char_length(btrim(author_name)) BETWEEN 1 AND 160),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organisation_id, project_id, version),
  UNIQUE (organisation_id, project_id, request_id),
  FOREIGN KEY (organisation_id, project_id) REFERENCES crossclause.project,
  FOREIGN KEY (organisation_id, project_id, previous_version) REFERENCES crossclause.project_preservation_hold_event,
  FOREIGN KEY (organisation_id, recorded_by) REFERENCES crossclause.membership
);

ALTER TABLE crossclause.project_preservation_hold_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.project_preservation_hold_event FORCE ROW LEVEL SECURITY;

CREATE POLICY project_preservation_hold_read_owner ON crossclause.project_preservation_hold_event FOR SELECT TO crossclause_app
  USING (organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid AND EXISTS (
    SELECT FROM crossclause.membership AS owner
    WHERE owner.organisation_id = project_preservation_hold_event.organisation_id
      AND owner.account_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
      AND owner.permission_role = 'owner' AND owner.revoked_at IS NULL
  ));

CREATE POLICY project_preservation_hold_append_owner ON crossclause.project_preservation_hold_event FOR INSERT TO crossclause_app
  WITH CHECK (
    organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
    AND recorded_by = nullif(current_setting('crossclause.actor_id', true), '')::uuid
    AND author_name = (SELECT actor.display_name FROM crossclause.account AS actor WHERE actor.account_id = recorded_by)
    AND EXISTS (
      SELECT FROM crossclause.membership AS owner
      WHERE owner.organisation_id = project_preservation_hold_event.organisation_id
        AND owner.account_id = recorded_by AND owner.permission_role = 'owner' AND owner.revoked_at IS NULL
    )
  );

GRANT SELECT ON crossclause.project_preservation_hold_event TO crossclause_app;
GRANT INSERT (organisation_id, project_id, version, request_id, active, reason, recorded_by, author_name)
  ON crossclause.project_preservation_hold_event TO crossclause_app;
