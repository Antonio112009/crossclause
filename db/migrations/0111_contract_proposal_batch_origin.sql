-- SPDX-License-Identifier: AGPL-3.0-only
ALTER TABLE crossclause.contract_revision
  ADD COLUMN proposal_batch boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT contract_revision_proposal_batch_shape
    CHECK (NOT proposal_batch OR (draft_edited AND editor_session_id IS NULL AND restored_from IS NULL AND undoes_revision IS NULL));

-- Link acceptance records from before revision origin was captured at save time.
CREATE POLICY proposal_batch_backfill_revision_read ON crossclause.contract_revision
  FOR SELECT TO crossclause_migrator USING (true);
CREATE POLICY proposal_batch_backfill_revision_write ON crossclause.contract_revision
  FOR UPDATE TO crossclause_migrator USING (true);
CREATE POLICY proposal_batch_backfill_decision_read ON crossclause.clause_proposal_decision
  FOR SELECT TO crossclause_migrator USING (true);

UPDATE crossclause.contract_revision AS revision SET proposal_batch = true
WHERE EXISTS (
  SELECT FROM crossclause.clause_proposal_decision AS decision
  WHERE (decision.organisation_id, decision.project_id, decision.contract_id, decision.applied_revision,
    decision.batch_id, decision.author_id)
    = (revision.organisation_id, revision.project_id, revision.contract_id, revision.revision,
       revision.request_id, revision.created_by)
    AND decision.status = 'accepted'
);

DROP POLICY proposal_batch_backfill_decision_read ON crossclause.clause_proposal_decision;
DROP POLICY proposal_batch_backfill_revision_write ON crossclause.contract_revision;
DROP POLICY proposal_batch_backfill_revision_read ON crossclause.contract_revision;

GRANT INSERT (proposal_batch) ON crossclause.contract_revision TO crossclause_app;
