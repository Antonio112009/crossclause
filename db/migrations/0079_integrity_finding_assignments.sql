-- SPDX-License-Identifier: AGPL-3.0-only
CREATE TABLE crossclause.integrity_finding_assignment (
  organisation_id uuid NOT NULL,
  project_id uuid NOT NULL,
  contract_id uuid NOT NULL,
  revision integer NOT NULL,
  rules_version integer NOT NULL CHECK (rules_version > 0),
  finding text NOT NULL CHECK (char_length(btrim(finding)) BETWEEN 1 AND 160),
  assignment_id uuid NOT NULL,
  replaces_id uuid,
  position bigint GENERATED ALWAYS AS IDENTITY,
  assignee_id uuid,
  assignee_name text CHECK (char_length(btrim(assignee_name)) BETWEEN 1 AND 160),
  recorded_by uuid NOT NULL,
  author_name text NOT NULL CHECK (char_length(btrim(author_name)) BETWEEN 1 AND 160),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK ((assignee_id IS NULL) = (assignee_name IS NULL)),
  CHECK (assignment_id <> replaces_id),
  PRIMARY KEY (organisation_id, project_id, contract_id, revision, rules_version, finding, assignment_id),
  UNIQUE NULLS NOT DISTINCT (organisation_id, project_id, contract_id, revision, rules_version, finding, replaces_id),
  FOREIGN KEY (organisation_id, project_id, contract_id, revision) REFERENCES crossclause.contract_revision,
  FOREIGN KEY (organisation_id, project_id, contract_id, revision, rules_version, finding, replaces_id)
    REFERENCES crossclause.integrity_finding_assignment,
  FOREIGN KEY (organisation_id, recorded_by) REFERENCES crossclause.membership,
  FOREIGN KEY (organisation_id, assignee_id) REFERENCES crossclause.membership
);

CREATE INDEX integrity_finding_assignment_order ON crossclause.integrity_finding_assignment
  (organisation_id, project_id, contract_id, revision, rules_version, finding, position DESC);

ALTER TABLE crossclause.integrity_finding_assignment ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.integrity_finding_assignment FORCE ROW LEVEL SECURITY;

CREATE POLICY integrity_finding_assignment_read_colleague ON crossclause.integrity_finding_assignment FOR SELECT TO crossclause_app
  USING (crossclause.can_discuss_contract(organisation_id, project_id, contract_id));

CREATE POLICY integrity_finding_assignment_write_reviewer ON crossclause.integrity_finding_assignment FOR INSERT TO crossclause_app
  WITH CHECK (
    crossclause.can_discuss_contract(organisation_id, project_id, contract_id)
    AND crossclause.project_is_active(organisation_id, project_id)
    AND recorded_by = nullif(current_setting('crossclause.actor_id', true), '')::uuid
    AND author_name = (SELECT actor.display_name FROM crossclause.account AS actor
      WHERE actor.account_id = integrity_finding_assignment.recorded_by)
    AND EXISTS (
      SELECT FROM crossclause.membership AS reviewer WHERE reviewer.organisation_id = integrity_finding_assignment.organisation_id
        AND reviewer.account_id = integrity_finding_assignment.recorded_by
        AND reviewer.permission_role IN ('owner', 'reviewer') AND reviewer.revoked_at IS NULL
    )
    AND (assignee_id IS NULL OR (assignee_id = recorded_by AND assignee_name = author_name) OR EXISTS (
      SELECT FROM crossclause.discussion_colleagues(organisation_id, project_id) AS colleague
      WHERE (colleague.account_id, colleague.display_name) = (assignee_id, assignee_name)
    ))
  );

GRANT SELECT ON crossclause.integrity_finding_assignment TO crossclause_app;
GRANT INSERT (organisation_id, project_id, contract_id, revision, rules_version, finding, assignment_id, replaces_id,
  assignee_id, assignee_name, recorded_by, author_name) ON crossclause.integrity_finding_assignment TO crossclause_app;
