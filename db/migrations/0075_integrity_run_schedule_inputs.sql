-- SPDX-License-Identifier: AGPL-3.0-only
ALTER TABLE crossclause.integrity_run
  ADD COLUMN schedule_links uuid[] NOT NULL DEFAULT ARRAY[]::uuid[],
  DROP CONSTRAINT integrity_run_checks_check,
  ADD CONSTRAINT integrity_run_has_checks CHECK (
    checks BETWEEN 0 AND 3 AND (checks > 0 OR cardinality(schedule_links) > 0)
  ),
  ADD CONSTRAINT integrity_run_schedule_scope CHECK (
    cardinality(schedule_links) <= 10 AND array_position(schedule_links, NULL) IS NULL
    AND (cardinality(schedule_links) = 0 OR executor_version >= 2)
  );

GRANT SELECT (schedule_links), INSERT (schedule_links) ON crossclause.integrity_run TO crossclause_app;

CREATE POLICY integrity_run_new_schedule_scope ON crossclause.integrity_run AS RESTRICTIVE
  FOR INSERT TO crossclause_app WITH CHECK (
    retry_of IS NOT NULL OR schedule_links = ARRAY(
      SELECT link.link_id FROM crossclause.snapshot_schedule_link AS link
      WHERE (link.organisation_id, link.project_id, link.agreement_contract_id, link.agreement_snapshot_id)
        = (integrity_run.organisation_id, integrity_run.project_id, integrity_run.contract_id, integrity_run.snapshot_id)
        AND link.removed_at IS NULL AND link.link_id = ANY(integrity_run.schedule_links)
      ORDER BY link.link_id
    )
  );

ALTER POLICY integrity_run_retry_matches_source ON crossclause.integrity_run WITH CHECK (
  retry_of IS NULL OR EXISTS (
    SELECT FROM crossclause.integrity_run AS source
    WHERE (source.organisation_id, source.project_id, source.contract_id, source.snapshot_id, source.run_id,
           source.revision, source.checks, source.rules_version, source.executor_version, source.schedule_links)
      = (integrity_run.organisation_id, integrity_run.project_id, integrity_run.contract_id,
         integrity_run.snapshot_id, integrity_run.retry_of, integrity_run.revision, integrity_run.checks,
         integrity_run.rules_version, integrity_run.executor_version, integrity_run.schedule_links)
      AND source.status = 'failed'
  )
);

-- The schedule-aware worker can also drain existing jobs, in the same queue order.
CREATE FUNCTION crossclause.claim_integrity_run_versions(next_lease uuid, supported_executors integer[])
  RETURNS TABLE (
    organisation_id uuid, project_id uuid, contract_id uuid, snapshot_id uuid, run_id uuid, revision integer,
    requester_id uuid, rules_version integer, checks integer
  )
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
AS $claim$
BEGIN
  IF next_lease IS NULL OR coalesce(cardinality(supported_executors), 0) = 0
    OR array_position(supported_executors, NULL) IS NOT NULL
    OR EXISTS (SELECT FROM unnest(supported_executors) AS executor(version) WHERE version < 1) THEN RETURN; END IF;
  RETURN QUERY
    WITH candidate AS (
      SELECT job.organisation_id, job.project_id, job.contract_id, job.run_id
      FROM crossclause.integrity_run AS job
      WHERE job.executor_version = ANY(supported_executors)
        AND (job.status = 'queued' OR (job.status = 'running' AND job.lease_expires_at < clock_timestamp()))
      ORDER BY job.requested_at, job.run_id
      FOR UPDATE SKIP LOCKED LIMIT 1
    ), claimed AS (
      UPDATE crossclause.integrity_run AS job
      SET status = CASE WHEN job.attempts = 3 THEN 'failed' ELSE 'running' END,
        attempts = least(job.attempts + 1, 3),
        lease_id = CASE WHEN job.attempts = 3 THEN NULL ELSE next_lease END,
        lease_expires_at = CASE WHEN job.attempts = 3 THEN NULL ELSE clock_timestamp() + interval '120 seconds' END,
        updated_at = clock_timestamp()
      FROM candidate
      WHERE (job.organisation_id, job.project_id, job.contract_id, job.run_id)
        = (candidate.organisation_id, candidate.project_id, candidate.contract_id, candidate.run_id)
      RETURNING job.*
    )
    SELECT claimed.organisation_id, claimed.project_id, claimed.contract_id, claimed.snapshot_id, claimed.run_id,
      claimed.revision, claimed.requester_id, claimed.rules_version, claimed.checks
    FROM claimed WHERE claimed.status = 'running';
END
$claim$;

REVOKE ALL ON FUNCTION crossclause.claim_integrity_run_versions(uuid, integer[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION crossclause.claim_integrity_run_versions(uuid, integer[]) TO crossclause_app;

-- Existing workers still claim jobs for a single exact executor.
CREATE OR REPLACE FUNCTION crossclause.claim_integrity_run(next_lease uuid, supported_executor integer)
  RETURNS TABLE (
    organisation_id uuid, project_id uuid, contract_id uuid, snapshot_id uuid, run_id uuid, revision integer,
    requester_id uuid, rules_version integer, checks integer
  )
  LANGUAGE sql
  SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
AS $claim$
  SELECT * FROM crossclause.claim_integrity_run_versions(next_lease, ARRAY[supported_executor])
$claim$;
