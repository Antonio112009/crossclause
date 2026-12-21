-- SPDX-License-Identifier: AGPL-3.0-only
ALTER TABLE crossclause.clause_proposal_decision
  ADD COLUMN successor_id uuid,
  DROP CONSTRAINT clause_proposal_decision_status_check,
  DROP CONSTRAINT clause_proposal_decision_check1,
  DROP CONSTRAINT clause_proposal_decision_check2,
  ADD CONSTRAINT clause_proposal_decision_status_check
    CHECK (status IN ('accepted', 'held', 'rejected', 'withdrawn', 'superseded')),
  ADD CONSTRAINT clause_proposal_decision_rationale_required
    CHECK ((status IN ('accepted', 'rejected')) = (rationale_id IS NOT NULL)),
  ADD CONSTRAINT clause_proposal_decision_reason_required
    CHECK ((status IN ('rejected', 'withdrawn', 'superseded')) = (reason IS NOT NULL)),
  ADD CONSTRAINT clause_proposal_decision_successor_required
    CHECK ((status = 'superseded') = (successor_id IS NOT NULL) AND proposal_id IS DISTINCT FROM successor_id),
  ADD CONSTRAINT clause_proposal_decision_successor_exists
    FOREIGN KEY (organisation_id, project_id, contract_id, successor_id) REFERENCES crossclause.clause_change_proposal;

DROP INDEX crossclause.clause_proposal_decision_closed;
CREATE UNIQUE INDEX clause_proposal_decision_closed ON crossclause.clause_proposal_decision
  (organisation_id, project_id, contract_id, proposal_id) WHERE status <> 'held';

GRANT INSERT (successor_id) ON crossclause.clause_proposal_decision TO crossclause_app;
