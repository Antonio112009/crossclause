-- SPDX-License-Identifier: AGPL-3.0-only
SELECT to_regclass('crossclause.integrity_deletion_outcome') IS NOT NULL AS has_outcomes
\gset

\if :has_outcomes
  SELECT EXISTS (
    SELECT FROM crossclause.integrity_deletion_outcome AS outcome
    JOIN crossclause.integrity_deletion_request AS request USING (organisation_id, project_id, request_id)
    WHERE outcome.decision = 'completed' AND NOT EXISTS (
      SELECT FROM pg_temp.integrity_deletions AS entry
      WHERE (entry.organisation_id, entry.project_id, entry.contract_id, entry.run_id) =
            (request.organisation_id, request.project_id, request.contract_id, request.run_id)
    )
  ) AS journal_incomplete
  \gset
\else
  \set journal_incomplete false
\endif

\if :journal_incomplete
  \echo incomplete-journal
\elif :replay_requested
  SELECT to_regclass('crossclause.integrity_run') IS NOT NULL AS has_runs,
    to_regclass('crossclause.integrity_run_receipt') IS NOT NULL AS has_receipts,
    EXISTS (
      SELECT FROM pg_catalog.pg_attribute
      WHERE attrelid = to_regclass('crossclause.integrity_run') AND attname = 'retry_of' AND NOT attisdropped
    ) AS has_retries
  \gset

  \if :has_runs
    \if :has_receipts
      DELETE FROM crossclause.integrity_run_receipt AS receipt
      USING pg_temp.integrity_deletions AS entry
      WHERE (receipt.organisation_id, receipt.project_id, receipt.contract_id, receipt.run_id)
          = (entry.organisation_id, entry.project_id, entry.contract_id, entry.run_id);
    \endif

    \if :has_retries
      UPDATE crossclause.integrity_run AS retry
      SET retry_of = NULL
      FROM pg_temp.integrity_deletions AS entry
      WHERE (retry.organisation_id, retry.project_id, retry.contract_id, retry.retry_of)
          = (entry.organisation_id, entry.project_id, entry.contract_id, entry.run_id);
    \endif

    WITH removed AS (
      DELETE FROM crossclause.integrity_run AS run
      USING pg_temp.integrity_deletions AS entry
      WHERE (run.organisation_id, run.project_id, run.contract_id, run.run_id)
          = (entry.organisation_id, entry.project_id, entry.contract_id, entry.run_id)
      RETURNING 1
    )
    SELECT count(*) FROM removed;
  \else
    SELECT 0;
  \endif
\else
  SELECT 0;
\endif
