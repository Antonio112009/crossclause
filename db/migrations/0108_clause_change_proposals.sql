-- SPDX-License-Identifier: AGPL-3.0-only
CREATE TABLE crossclause.clause_change_proposal (
  organisation_id uuid NOT NULL,
  project_id uuid NOT NULL,
  contract_id uuid NOT NULL,
  proposal_id uuid NOT NULL,
  proposal_number integer NOT NULL CHECK (proposal_number > 0),
  clause_id text NOT NULL,
  base_revision integer NOT NULL,
  range_start integer NOT NULL CHECK (range_start >= 1),
  range_end integer NOT NULL CHECK (range_end <= 1000000 AND range_end > range_start AND range_end - range_start <= 500),
  original_text text NOT NULL CHECK (char_length(btrim(original_text)) BETWEEN 1 AND 500),
  replacement_text text NOT NULL CHECK (char_length(btrim(replacement_text)) BETWEEN 1 AND 1500),
  reason text NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 1 AND 2000),
  expected_effect text NOT NULL CHECK (char_length(btrim(expected_effect)) BETWEEN 1 AND 2000),
  risk_scenario text CHECK (risk_scenario IS NULL OR char_length(btrim(risk_scenario)) BETWEEN 1 AND 2000),
  sources jsonb NOT NULL CHECK (
    jsonb_typeof(sources) = 'array' AND jsonb_array_length(sources) <= 5 AND octet_length(sources::text) <= 16000
    AND NOT jsonb_path_exists(sources,
      '$[*] ? (@.type() != "object" || !(exists(@.reference ? (@.type() == "string"))) || !(exists(@.note ? (@.type() == "string"))))')
  ),
  author_id uuid NOT NULL,
  author_name text NOT NULL CHECK (char_length(btrim(author_name)) BETWEEN 1 AND 160),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organisation_id, project_id, contract_id, proposal_id),
  UNIQUE (organisation_id, project_id, contract_id, proposal_number),
  CHECK (original_text <> replacement_text),
  FOREIGN KEY (organisation_id, project_id, contract_id, base_revision) REFERENCES crossclause.contract_revision,
  FOREIGN KEY (organisation_id, author_id) REFERENCES crossclause.membership
);

CREATE INDEX clause_change_proposal_timeline ON crossclause.clause_change_proposal
  (organisation_id, project_id, contract_id, clause_id, proposal_number DESC);

ALTER TABLE crossclause.clause_change_proposal ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.clause_change_proposal FORCE ROW LEVEL SECURITY;

CREATE POLICY clause_change_proposal_read_colleague ON crossclause.clause_change_proposal FOR SELECT TO crossclause_app
  USING (crossclause.can_discuss_contract(organisation_id, project_id, contract_id));

CREATE POLICY clause_change_proposal_append_editor ON crossclause.clause_change_proposal FOR INSERT TO crossclause_app
  WITH CHECK (
    crossclause.can_discuss_contract(organisation_id, project_id, contract_id)
    AND crossclause.can_edit_project(organisation_id, project_id)
    AND author_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
    AND author_name = (SELECT actor.display_name FROM crossclause.account AS actor
      WHERE actor.account_id = clause_change_proposal.author_id)
    AND EXISTS (
      SELECT FROM crossclause.contract_revision AS revision
      WHERE (revision.organisation_id, revision.project_id, revision.contract_id, revision.revision)
        = (clause_change_proposal.organisation_id, clause_change_proposal.project_id,
           clause_change_proposal.contract_id, clause_change_proposal.base_revision)
        AND (revision.draft -> 'clauses') ? clause_change_proposal.clause_id
    )
  );

GRANT SELECT ON crossclause.clause_change_proposal TO crossclause_app;
GRANT INSERT (organisation_id, project_id, contract_id, proposal_id, proposal_number, clause_id, base_revision,
  range_start, range_end, original_text, replacement_text, reason, expected_effect, risk_scenario, sources,
  author_id, author_name) ON crossclause.clause_change_proposal TO crossclause_app;

\set project_purge_schema crossclause
\ir ../purge-project-data.sql
\unset project_purge_schema
