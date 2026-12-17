-- SPDX-License-Identifier: AGPL-3.0-only
ALTER TABLE crossclause.integrity_run
  ADD COLUMN retry_of uuid,
  ADD CONSTRAINT integrity_retry_not_self CHECK (retry_of IS DISTINCT FROM run_id),
  ADD FOREIGN KEY (organisation_id, project_id, contract_id, retry_of) REFERENCES crossclause.integrity_run;

CREATE UNIQUE INDEX integrity_run_one_retry
  ON crossclause.integrity_run (organisation_id, project_id, contract_id, retry_of)
  WHERE retry_of IS NOT NULL;

CREATE POLICY integrity_run_retry_matches_source ON crossclause.integrity_run AS RESTRICTIVE
  FOR INSERT TO crossclause_app WITH CHECK (
    retry_of IS NULL OR EXISTS (
      SELECT FROM crossclause.integrity_run AS source
      WHERE (source.organisation_id, source.project_id, source.contract_id, source.snapshot_id, source.run_id,
             source.revision, source.checks, source.rules_version, source.executor_version)
        = (integrity_run.organisation_id, integrity_run.project_id, integrity_run.contract_id,
           integrity_run.snapshot_id, integrity_run.retry_of, integrity_run.revision, integrity_run.checks,
           integrity_run.rules_version, integrity_run.executor_version)
        AND source.status = 'failed'
    )
  );

GRANT SELECT (retry_of), INSERT (retry_of) ON crossclause.integrity_run TO crossclause_app;
