-- SPDX-License-Identifier: AGPL-3.0-only
CREATE FUNCTION crossclause.saved_clause_changed(target_organisation uuid, target_project uuid, target_contract uuid,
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
      AND (saved.draft -> 'clauses' -> target_clause) IS DISTINCT FROM (previous.draft -> 'clauses' -> target_clause)
  )
$wording$;

REVOKE ALL ON FUNCTION crossclause.saved_clause_changed(uuid, uuid, uuid, integer, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION crossclause.saved_clause_changed(uuid, uuid, uuid, integer, text) TO crossclause_app;

CREATE TABLE crossclause.clause_rationale (
  organisation_id uuid NOT NULL,
  project_id uuid NOT NULL,
  contract_id uuid NOT NULL,
  clause_id text NOT NULL,
  revision integer NOT NULL,
  entry_id uuid NOT NULL,
  replaces_id uuid,
  outcome text NOT NULL CHECK (outcome IN ('change', 'keep', 'declined', 'superseded')),
  reason text NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 1 AND 2000),
  sources jsonb NOT NULL CHECK (
    jsonb_typeof(sources) = 'array' AND jsonb_array_length(sources) <= 5 AND octet_length(sources::text) <= 16000
    AND NOT jsonb_path_exists(sources,
      '$[*] ? (@.type() != "object" || !(exists(@.reference ? (@.type() == "string"))) || !(exists(@.note ? (@.type() == "string"))))')
  ),
  author_id uuid NOT NULL,
  author_name text NOT NULL CHECK (char_length(btrim(author_name)) BETWEEN 1 AND 160),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organisation_id, project_id, contract_id, entry_id),
  UNIQUE (organisation_id, project_id, contract_id, clause_id, revision, entry_id),
  UNIQUE (organisation_id, project_id, contract_id, replaces_id),
  CHECK (entry_id <> replaces_id),
  CHECK (outcome <> 'superseded' OR replaces_id IS NOT NULL),
  FOREIGN KEY (organisation_id, project_id, contract_id, revision) REFERENCES crossclause.contract_revision,
  FOREIGN KEY (organisation_id, project_id, contract_id, clause_id, revision, replaces_id)
    REFERENCES crossclause.clause_rationale (organisation_id, project_id, contract_id, clause_id, revision, entry_id),
  FOREIGN KEY (organisation_id, author_id) REFERENCES crossclause.membership
);

CREATE INDEX clause_rationale_chronology ON crossclause.clause_rationale
  (organisation_id, project_id, contract_id, clause_id, recorded_at DESC, entry_id DESC);

ALTER TABLE crossclause.clause_rationale ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.clause_rationale FORCE ROW LEVEL SECURITY;

CREATE POLICY clause_rationale_read_colleague ON crossclause.clause_rationale FOR SELECT TO crossclause_app
  USING (crossclause.can_discuss_contract(organisation_id, project_id, contract_id));

CREATE POLICY clause_rationale_append_editor ON crossclause.clause_rationale FOR INSERT TO crossclause_app
  WITH CHECK (
    crossclause.can_discuss_contract(organisation_id, project_id, contract_id)
    AND crossclause.can_edit_project(organisation_id, project_id)
    AND author_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
    AND author_name = (SELECT actor.display_name FROM crossclause.account AS actor WHERE actor.account_id = clause_rationale.author_id)
    AND EXISTS (
      SELECT FROM crossclause.contract_revision AS saved
      WHERE (saved.organisation_id, saved.project_id, saved.contract_id, saved.revision)
        = (clause_rationale.organisation_id, clause_rationale.project_id, clause_rationale.contract_id, clause_rationale.revision)
        AND (saved.draft -> 'clauses') ? clause_rationale.clause_id
    )
    AND (outcome <> 'change' OR crossclause.saved_clause_changed(organisation_id, project_id, contract_id, revision, clause_id))
  );

GRANT SELECT ON crossclause.clause_rationale TO crossclause_app;
GRANT INSERT (organisation_id, project_id, contract_id, clause_id, revision, entry_id, replaces_id, outcome, reason, sources,
  author_id, author_name) ON crossclause.clause_rationale TO crossclause_app;

\set project_purge_schema crossclause
\ir ../purge-project-data.sql
\unset project_purge_schema
