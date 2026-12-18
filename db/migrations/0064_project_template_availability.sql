-- SPDX-License-Identifier: AGPL-3.0-only
CREATE TABLE crossclause.project_template_availability_event (
  organisation_id uuid NOT NULL,
  project_id uuid NOT NULL,
  template_id uuid NOT NULL,
  template_version integer NOT NULL,
  availability_version integer NOT NULL CHECK (availability_version > 0),
  previous_version integer GENERATED ALWAYS AS (nullif(availability_version - 1, 0)) STORED,
  request_id uuid NOT NULL,
  recorded_by uuid NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organisation_id, project_id, template_id, template_version, availability_version),
  UNIQUE (organisation_id, project_id, template_id, template_version, request_id),
  FOREIGN KEY (organisation_id, project_id, template_id, template_version) REFERENCES crossclause.project_template,
  FOREIGN KEY (organisation_id, project_id, template_id, template_version, previous_version)
    REFERENCES crossclause.project_template_availability_event,
  FOREIGN KEY (organisation_id, recorded_by) REFERENCES crossclause.membership
);

ALTER TABLE crossclause.project_template_availability_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.project_template_availability_event FORCE ROW LEVEL SECURITY;

CREATE POLICY project_template_availability_read_editor ON crossclause.project_template_availability_event
  FOR SELECT TO crossclause_app USING (crossclause.can_edit_project(organisation_id, project_id));
CREATE POLICY project_template_availability_append_owner ON crossclause.project_template_availability_event
  FOR INSERT TO crossclause_app WITH CHECK (
    crossclause.can_edit_project(organisation_id, project_id)
    AND recorded_by = nullif(current_setting('crossclause.actor_id', true), '')::uuid
    AND EXISTS (
      SELECT FROM crossclause.membership AS owner
      WHERE owner.organisation_id = project_template_availability_event.organisation_id
        AND owner.account_id = recorded_by AND owner.permission_role = 'owner' AND owner.revoked_at IS NULL
    )
  );

CREATE VIEW crossclause.project_template_availability WITH (security_invoker = true, security_barrier = true) AS
SELECT DISTINCT ON (organisation_id, project_id, template_id, template_version)
  organisation_id, project_id, template_id, template_version, availability_version,
  availability_version % 2 = 1 AS withdrawn
FROM crossclause.project_template_availability_event
ORDER BY organisation_id, project_id, template_id, template_version, availability_version DESC;

GRANT SELECT ON crossclause.project_template_availability_event, crossclause.project_template_availability TO crossclause_app;
GRANT INSERT (organisation_id, project_id, template_id, template_version, availability_version, request_id, recorded_by)
  ON crossclause.project_template_availability_event TO crossclause_app;
