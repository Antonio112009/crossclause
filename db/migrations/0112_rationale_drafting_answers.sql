-- SPDX-License-Identifier: AGPL-3.0-only
ALTER TABLE crossclause.clause_rationale
  ADD COLUMN decision_question text,
  ADD COLUMN decision_id uuid,
  ADD CHECK ((decision_question IS NULL) = (decision_id IS NULL)),
  ADD FOREIGN KEY (organisation_id, project_id, contract_id, decision_question, decision_id)
    REFERENCES crossclause.drafting_question_decision;

GRANT INSERT (decision_question, decision_id) ON crossclause.clause_rationale TO crossclause_app;
