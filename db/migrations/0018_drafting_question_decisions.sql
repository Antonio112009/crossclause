-- SPDX-License-Identifier: AGPL-3.0-only
CREATE TABLE crossclause.drafting_question_decision (
  organisation_id uuid NOT NULL,
  project_id uuid NOT NULL,
  contract_id uuid NOT NULL,
  question_key text NOT NULL CHECK (question_key ~ '^[a-z0-9][a-z0-9-]{0,80}$'),
  decision_id uuid NOT NULL,
  replaces_id uuid,
  position bigint GENERATED ALWAYS AS IDENTITY,
  revision integer NOT NULL,
  clause_id text,
  state text NOT NULL CHECK (state IN ('answered', 'deferred', 'inapplicable', 'reopened')),
  body text CHECK (char_length(btrim(body)) BETWEEN 1 AND 10000),
  recorded_by uuid NOT NULL,
  author_name text NOT NULL CHECK (char_length(btrim(author_name)) BETWEEN 1 AND 160),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (state NOT IN ('answered', 'inapplicable') OR body IS NOT NULL),
  CHECK (state <> 'reopened' OR replaces_id IS NOT NULL),
  CHECK (decision_id <> replaces_id),
  PRIMARY KEY (organisation_id, project_id, contract_id, question_key, decision_id),
  UNIQUE NULLS NOT DISTINCT (organisation_id, project_id, contract_id, question_key, replaces_id),
  FOREIGN KEY (organisation_id, project_id, contract_id, revision) REFERENCES crossclause.contract_revision,
  FOREIGN KEY (organisation_id, project_id, contract_id, question_key, replaces_id)
    REFERENCES crossclause.drafting_question_decision,
  FOREIGN KEY (organisation_id, recorded_by) REFERENCES crossclause.membership
);

CREATE INDEX drafting_question_decision_latest
  ON crossclause.drafting_question_decision (organisation_id, project_id, contract_id, question_key, position DESC);

ALTER TABLE crossclause.drafting_question_decision ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.drafting_question_decision FORCE ROW LEVEL SECURITY;

CREATE POLICY drafting_question_decision_read_editor ON crossclause.drafting_question_decision FOR SELECT TO crossclause_app
  USING (crossclause.can_edit_project(organisation_id, project_id));

CREATE POLICY drafting_question_decision_write_editor ON crossclause.drafting_question_decision FOR INSERT TO crossclause_app
  WITH CHECK (
    crossclause.can_edit_project(organisation_id, project_id)
    AND recorded_by = nullif(current_setting('crossclause.actor_id', true), '')::uuid
    AND author_name = (SELECT actor.display_name FROM crossclause.account AS actor
      WHERE actor.account_id = drafting_question_decision.recorded_by)
    AND (clause_id IS NULL OR EXISTS (
      SELECT FROM crossclause.contract_revision AS revision
      WHERE (revision.organisation_id, revision.project_id, revision.contract_id, revision.revision) =
        (drafting_question_decision.organisation_id, drafting_question_decision.project_id,
          drafting_question_decision.contract_id, drafting_question_decision.revision)
        AND (revision.draft -> 'clauses') ? drafting_question_decision.clause_id
    ))
  );

GRANT SELECT ON crossclause.drafting_question_decision TO crossclause_app;
GRANT INSERT (organisation_id, project_id, contract_id, question_key, decision_id, replaces_id,
  revision, clause_id, state, body, recorded_by, author_name) ON crossclause.drafting_question_decision TO crossclause_app;
