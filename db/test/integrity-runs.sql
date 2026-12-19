-- SPDX-License-Identifier: AGPL-3.0-only
BEGIN;
DO $test$
DECLARE
  organisation uuid := '20000000-0000-4000-8000-000000000001';
  actor uuid := '10000000-0000-4000-8000-000000000001';
  project uuid := gen_random_uuid();
  contract uuid := gen_random_uuid();
  snapshot uuid := gen_random_uuid();
  recovered uuid := gen_random_uuid();
  exhausted uuid := gen_random_uuid();
  old_lease uuid := gen_random_uuid();
  new_lease uuid := gen_random_uuid();
  last_lease uuid := gen_random_uuid();
BEGIN
  INSERT INTO crossclause.project (organisation_id, project_id, name, created_by)
  VALUES (organisation, project, 'Queue lease fixture', actor);
  INSERT INTO crossclause.contract (organisation_id, project_id, contract_id, title, created_by)
  VALUES (organisation, project, contract, 'Queue lease fixture', actor);
  INSERT INTO crossclause.contract_revision
    (organisation_id, project_id, contract_id, revision, request_id, draft, created_by)
  VALUES (organisation, project, contract, 1, gen_random_uuid(), '{}', actor);
  INSERT INTO crossclause.contract_snapshot
    (organisation_id, project_id, contract_id, snapshot_id, revision, named_by, name)
  VALUES (organisation, project, contract, snapshot, 1, actor, 'Queue lease fixture');
  INSERT INTO crossclause.integrity_run
    (organisation_id, project_id, contract_id, snapshot_id, run_id, revision, requester_id,
     rules_version, executor_version, checks, status, attempts, lease_id, lease_expires_at)
  VALUES
    (organisation, project, contract, snapshot, recovered, 1, actor, 2, 1, 1, 'running', 1,
      old_lease, clock_timestamp() - interval '1 second'),
    (organisation, project, contract, snapshot, exhausted, 1, actor, 2, 1, 1, 'running', 3,
      last_lease, clock_timestamp() - interval '1 second');

  IF NOT has_column_privilege('crossclause_app', 'crossclause.integrity_run', 'parameters_version', 'SELECT')
    OR has_column_privilege('crossclause_app', 'crossclause.integrity_run', 'parameters_version', 'INSERT')
    OR has_column_privilege('crossclause_app', 'crossclause.integrity_run', 'parameters_version', 'UPDATE') THEN
    RAISE EXCEPTION 'unexpected permission on saved integrity parameter versions';
  END IF;

  SET LOCAL ROLE crossclause_app;
  IF EXISTS (SELECT FROM crossclause.claim_integrity_run(new_lease, 2)) THEN
    RAISE EXCEPTION 'incompatible executor claimed a job';
  END IF;
  IF crossclause.finish_integrity_run(old_lease, 'completed', '{}') THEN
    RAISE EXCEPTION 'expired worker recorded a result';
  END IF;

  -- Both rows were eligible. Reaching the exhausted row first returns an empty claim.
  PERFORM crossclause.claim_integrity_run(new_lease, 1);
  PERFORM crossclause.claim_integrity_run(gen_random_uuid(), 1);
  RESET ROLE;

  SELECT lease_id INTO new_lease FROM crossclause.integrity_run WHERE run_id = recovered;
  IF NOT EXISTS (SELECT FROM crossclause.integrity_run WHERE run_id = recovered AND status = 'running' AND attempts = 2 AND parameters_version = 1)
    OR NOT EXISTS (SELECT FROM crossclause.integrity_run WHERE run_id = exhausted AND status = 'failed' AND attempts = 3)
    OR new_lease IS NULL OR new_lease = old_lease THEN
    RAISE EXCEPTION 'lease retry did not reclaim the interrupted run and fail the exhausted run';
  END IF;

  SET LOCAL ROLE crossclause_app;
  IF crossclause.finish_integrity_run(new_lease, 'completed', NULL) THEN
    RAISE EXCEPTION 'worker marked a run complete without a result';
  END IF;
  IF NOT crossclause.finish_integrity_run(new_lease, 'completed', '{}') THEN
    RAISE EXCEPTION 'current worker could not record a result';
  END IF;
  IF crossclause.finish_integrity_run(new_lease, 'failed', NULL) THEN
    RAISE EXCEPTION 'terminal result was overwritten';
  END IF;
  RESET ROLE;
END
$test$;
ROLLBACK;
