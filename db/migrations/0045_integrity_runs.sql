-- SPDX-License-Identifier: AGPL-3.0-only
CREATE TABLE crossclause.integrity_run (
  organisation_id uuid NOT NULL,
  project_id uuid NOT NULL,
  contract_id uuid NOT NULL,
  snapshot_id uuid NOT NULL,
  run_id uuid NOT NULL,
  revision integer NOT NULL,
  requester_id uuid NOT NULL,
  rules_version integer NOT NULL CHECK (rules_version > 0),
  executor_version integer NOT NULL CHECK (executor_version > 0),
  checks integer NOT NULL CHECK (checks BETWEEN 1 AND 3),
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'completed', 'failed', 'cancelled')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 3),
  lease_id uuid,
  lease_expires_at timestamptz,
  result jsonb,
  requested_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organisation_id, project_id, contract_id, run_id),
  UNIQUE (lease_id),
  FOREIGN KEY (organisation_id, project_id, contract_id, snapshot_id) REFERENCES crossclause.contract_snapshot,
  FOREIGN KEY (organisation_id, project_id, contract_id, revision) REFERENCES crossclause.contract_revision,
  FOREIGN KEY (organisation_id, requester_id) REFERENCES crossclause.membership,
  CHECK (status <> 'running' OR (lease_id IS NOT NULL AND lease_expires_at IS NOT NULL)),
  CHECK (status <> 'completed' OR coalesce(jsonb_typeof(result) = 'object', false))
);

CREATE INDEX integrity_run_queue ON crossclause.integrity_run (requested_at, run_id)
  WHERE status IN ('queued', 'running');

ALTER TABLE crossclause.integrity_run ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.integrity_run FORCE ROW LEVEL SECURITY;

CREATE POLICY integrity_run_read_colleague ON crossclause.integrity_run FOR SELECT TO crossclause_app
  USING (crossclause.can_discuss_contract(organisation_id, project_id, contract_id));

CREATE POLICY integrity_run_create_editor ON crossclause.integrity_run FOR INSERT TO crossclause_app
  WITH CHECK (
    requester_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
    AND crossclause.can_edit_project(organisation_id, project_id)
    AND EXISTS (
      SELECT FROM crossclause.contract_snapshot AS snapshot
      WHERE (snapshot.organisation_id, snapshot.project_id, snapshot.contract_id, snapshot.snapshot_id, snapshot.revision)
        = (integrity_run.organisation_id, integrity_run.project_id, integrity_run.contract_id,
           integrity_run.snapshot_id, integrity_run.revision)
    )
  );

CREATE POLICY integrity_run_cancel_requester ON crossclause.integrity_run FOR UPDATE TO crossclause_app
  USING (
    requester_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
    AND status IN ('queued', 'running') AND crossclause.can_edit_project(organisation_id, project_id)
  )
  WITH CHECK (
    requester_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
    AND status = 'cancelled' AND crossclause.can_edit_project(organisation_id, project_id)
  );

CREATE POLICY integrity_run_worker_read ON crossclause.integrity_run FOR SELECT TO crossclause_migrator USING (true);
CREATE POLICY integrity_run_worker_update ON crossclause.integrity_run FOR UPDATE TO crossclause_migrator USING (true);

GRANT SELECT (organisation_id, project_id, contract_id, snapshot_id, run_id, revision, requester_id,
  rules_version, executor_version, checks, status, attempts, result, requested_at, updated_at)
  ON crossclause.integrity_run TO crossclause_app;
GRANT INSERT (organisation_id, project_id, contract_id, snapshot_id, run_id, revision, requester_id,
  rules_version, executor_version, checks) ON crossclause.integrity_run TO crossclause_app;
GRANT UPDATE (status, updated_at) ON crossclause.integrity_run TO crossclause_app;

CREATE FUNCTION crossclause.claim_integrity_run(next_lease uuid, supported_executor integer)
  RETURNS TABLE (
    organisation_id uuid, project_id uuid, contract_id uuid, snapshot_id uuid, run_id uuid, revision integer,
    requester_id uuid, rules_version integer, checks integer
  )
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
AS $claim$
BEGIN
  IF next_lease IS NULL OR supported_executor IS NULL OR supported_executor < 1 THEN RETURN; END IF;
  RETURN QUERY
    WITH candidate AS (
      SELECT job.organisation_id, job.project_id, job.contract_id, job.run_id
      FROM crossclause.integrity_run AS job
      WHERE job.executor_version = supported_executor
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

CREATE FUNCTION crossclause.finish_integrity_run(active_lease uuid, outcome text, output jsonb)
  RETURNS boolean
  LANGUAGE sql
  SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
AS $finish$
  WITH finished AS (
    UPDATE crossclause.integrity_run
    SET status = outcome, result = output, lease_id = NULL, lease_expires_at = NULL, updated_at = clock_timestamp()
    WHERE lease_id = active_lease AND status = 'running' AND lease_expires_at >= clock_timestamp()
      AND outcome IN ('completed', 'failed', 'cancelled')
      AND CASE WHEN outcome = 'completed' THEN
        output IS NOT NULL AND jsonb_typeof(output) = 'object' AND pg_column_size(output) <= 2000000
      ELSE output IS NULL END
    RETURNING run_id
  )
  SELECT EXISTS (SELECT FROM finished)
$finish$;

REVOKE ALL ON FUNCTION crossclause.claim_integrity_run(uuid, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION crossclause.finish_integrity_run(uuid, text, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION crossclause.claim_integrity_run(uuid, integer), crossclause.finish_integrity_run(uuid, text, jsonb)
  TO crossclause_app;
