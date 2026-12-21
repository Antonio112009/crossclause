-- SPDX-License-Identifier: AGPL-3.0-only
CREATE FUNCTION crossclause.clause_wording(body jsonb) RETURNS jsonb
LANGUAGE sql IMMUTABLE STRICT SET search_path = pg_catalog
AS $wording$
  SELECT jsonb_build_object('content', body -> 'content',
    'attributes', coalesce((body -> 'attrs') - 'parent', '{}'::jsonb))
$wording$;

CREATE OR REPLACE FUNCTION crossclause.saved_clause_changed(target_organisation uuid, target_project uuid, target_contract uuid,
    target_revision integer, target_clause text)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog
AS $wording$
  SELECT EXISTS (
    SELECT FROM crossclause.contract_revision AS saved
    LEFT JOIN crossclause.contract_revision AS previous
      ON (previous.organisation_id, previous.project_id, previous.contract_id, previous.revision)
        = (saved.organisation_id, saved.project_id, saved.contract_id, saved.revision - 1)
    WHERE (saved.organisation_id, saved.project_id, saved.contract_id, saved.revision)
      = (target_organisation, target_project, target_contract, target_revision)
      AND (saved.draft -> 'clauses') ? target_clause
      AND crossclause.clause_wording(saved.draft -> 'clauses' -> target_clause) IS DISTINCT FROM
        crossclause.clause_wording(previous.draft -> 'clauses' -> target_clause)
  )
$wording$;

CREATE TABLE crossclause.clause_proposal_decision (
  organisation_id uuid NOT NULL,
  project_id uuid NOT NULL,
  contract_id uuid NOT NULL,
  decision_order bigint GENERATED ALWAYS AS IDENTITY,
  batch_id uuid NOT NULL,
  proposal_id uuid NOT NULL,
  reviewed_revision integer NOT NULL,
  applied_revision integer,
  rationale_id uuid,
  status text NOT NULL CHECK (status IN ('accepted', 'held', 'rejected')),
  reason text CHECK (reason IS NULL OR char_length(btrim(reason)) BETWEEN 1 AND 2000),
  author_id uuid NOT NULL,
  author_name text NOT NULL CHECK (char_length(btrim(author_name)) BETWEEN 1 AND 160),
  decided_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organisation_id, project_id, contract_id, batch_id, proposal_id),
  CHECK ((status = 'accepted' AND applied_revision IS NOT NULL AND applied_revision > reviewed_revision)
    OR (status <> 'accepted' AND applied_revision IS NULL)),
  CHECK ((status = 'held') = (rationale_id IS NULL)),
  CHECK ((status = 'rejected') = (reason IS NOT NULL)),
  FOREIGN KEY (organisation_id, project_id, contract_id, proposal_id) REFERENCES crossclause.clause_change_proposal,
  FOREIGN KEY (organisation_id, project_id, contract_id, reviewed_revision) REFERENCES crossclause.contract_revision,
  FOREIGN KEY (organisation_id, project_id, contract_id, applied_revision) REFERENCES crossclause.contract_revision,
  FOREIGN KEY (organisation_id, project_id, contract_id, rationale_id) REFERENCES crossclause.clause_rationale,
  FOREIGN KEY (organisation_id, author_id) REFERENCES crossclause.membership
);

CREATE INDEX clause_proposal_decision_history ON crossclause.clause_proposal_decision
  (organisation_id, project_id, contract_id, proposal_id, decision_order DESC);
CREATE UNIQUE INDEX clause_proposal_decision_closed ON crossclause.clause_proposal_decision
  (organisation_id, project_id, contract_id, proposal_id) WHERE status IN ('accepted', 'rejected');

ALTER TABLE crossclause.clause_proposal_decision ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.clause_proposal_decision FORCE ROW LEVEL SECURITY;

CREATE POLICY clause_proposal_decision_read_colleague ON crossclause.clause_proposal_decision FOR SELECT TO crossclause_app
  USING (crossclause.can_discuss_contract(organisation_id, project_id, contract_id));

CREATE POLICY clause_proposal_decision_append_editor ON crossclause.clause_proposal_decision FOR INSERT TO crossclause_app
  WITH CHECK (
    crossclause.can_discuss_contract(organisation_id, project_id, contract_id)
    AND crossclause.can_edit_project(organisation_id, project_id)
    AND author_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
    AND author_name = (SELECT actor.display_name FROM crossclause.account AS actor
      WHERE actor.account_id = clause_proposal_decision.author_id)
  );

GRANT SELECT ON crossclause.clause_proposal_decision TO crossclause_app;
GRANT INSERT (organisation_id, project_id, contract_id, batch_id, proposal_id, reviewed_revision,
  applied_revision, rationale_id, status, reason, author_id, author_name) ON crossclause.clause_proposal_decision TO crossclause_app;

CREATE UNIQUE INDEX clause_proposal_decision_rationale ON crossclause.clause_proposal_decision
  (organisation_id, project_id, contract_id, rationale_id) WHERE rationale_id IS NOT NULL;

CREATE VIEW crossclause.clause_proposal_rationale WITH (security_invoker = true) AS
SELECT decision.organisation_id, decision.project_id, decision.contract_id, decision.rationale_id,
  decision.reviewed_revision, proposal.proposal_number, proposal.base_revision
FROM crossclause.clause_proposal_decision AS decision
JOIN crossclause.clause_change_proposal AS proposal USING (organisation_id, project_id, contract_id, proposal_id)
WHERE decision.rationale_id IS NOT NULL;

GRANT SELECT ON crossclause.clause_proposal_rationale TO crossclause_app;

\set project_purge_schema crossclause
\ir ../purge-project-data.sql
\unset project_purge_schema
