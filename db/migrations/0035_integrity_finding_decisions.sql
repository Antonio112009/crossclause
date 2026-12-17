-- SPDX-License-Identifier: AGPL-3.0-only
CREATE TABLE crossclause.integrity_finding_decision (
  organisation_id uuid NOT NULL,
  project_id uuid NOT NULL,
  contract_id uuid NOT NULL,
  revision integer NOT NULL,
  rules_version integer NOT NULL CHECK (rules_version > 0),
  finding text NOT NULL CHECK (char_length(btrim(finding)) BETWEEN 1 AND 160),
  decision_id uuid NOT NULL,
  replaces_id uuid,
  position bigint GENERATED ALWAYS AS IDENTITY,
  outcome text NOT NULL CHECK (outcome IN ('confirmed', 'dismissed', 'risk-accepted', 'referred', 'reopened')),
  reason text NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 1 AND 10000),
  recorded_by uuid NOT NULL,
  author_name text NOT NULL CHECK (char_length(btrim(author_name)) BETWEEN 1 AND 160),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (outcome <> 'reopened' OR replaces_id IS NOT NULL),
  CHECK (decision_id <> replaces_id),
  PRIMARY KEY (organisation_id, project_id, contract_id, revision, rules_version, finding, decision_id),
  UNIQUE NULLS NOT DISTINCT (organisation_id, project_id, contract_id, revision, rules_version, finding, replaces_id),
  FOREIGN KEY (organisation_id, project_id, contract_id, revision) REFERENCES crossclause.contract_revision,
  FOREIGN KEY (organisation_id, project_id, contract_id, revision, rules_version, finding, replaces_id)
    REFERENCES crossclause.integrity_finding_decision,
  FOREIGN KEY (organisation_id, recorded_by) REFERENCES crossclause.membership
);

CREATE INDEX integrity_finding_decision_order ON crossclause.integrity_finding_decision
  (organisation_id, project_id, contract_id, revision, rules_version, finding, position DESC);

ALTER TABLE crossclause.integrity_finding_decision ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.integrity_finding_decision FORCE ROW LEVEL SECURITY;

CREATE POLICY integrity_finding_decision_read_colleague ON crossclause.integrity_finding_decision FOR SELECT TO crossclause_app
  USING (crossclause.can_discuss_contract(organisation_id, project_id, contract_id));

CREATE POLICY integrity_finding_decision_write_reviewer ON crossclause.integrity_finding_decision FOR INSERT TO crossclause_app
  WITH CHECK (
    crossclause.can_discuss_contract(organisation_id, project_id, contract_id)
    AND crossclause.project_is_active(organisation_id, project_id)
    AND recorded_by = nullif(current_setting('crossclause.actor_id', true), '')::uuid
    AND author_name = (SELECT actor.display_name FROM crossclause.account AS actor
      WHERE actor.account_id = integrity_finding_decision.recorded_by)
    AND EXISTS (
      SELECT FROM crossclause.membership AS reviewer WHERE reviewer.organisation_id = integrity_finding_decision.organisation_id
        AND reviewer.account_id = integrity_finding_decision.recorded_by
        AND reviewer.permission_role IN ('owner', 'reviewer') AND reviewer.revoked_at IS NULL
    )
  );

GRANT SELECT ON crossclause.integrity_finding_decision TO crossclause_app;
GRANT INSERT (organisation_id, project_id, contract_id, revision, rules_version, finding, decision_id, replaces_id,
  outcome, reason, recorded_by, author_name) ON crossclause.integrity_finding_decision TO crossclause_app;
