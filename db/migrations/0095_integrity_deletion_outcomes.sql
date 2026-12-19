-- SPDX-License-Identifier: AGPL-3.0-only
ALTER TABLE crossclause.integrity_deletion_request
  ADD COLUMN operation_id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid();

CREATE TABLE crossclause.integrity_deletion_outcome (
  organisation_id uuid NOT NULL,
  project_id uuid NOT NULL,
  request_id uuid NOT NULL,
  decision text NOT NULL CHECK (decision IN ('completed', 'cancelled')),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organisation_id, project_id, request_id),
  FOREIGN KEY (organisation_id, project_id, request_id) REFERENCES crossclause.integrity_deletion_request
);

CREATE FUNCTION crossclause.complete_integrity_deletion(target_organisation uuid, target_project uuid, target_request uuid)
RETURNS text LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp SET lock_timeout = '5s' AS $$
DECLARE
  confirmation crossclause.integrity_deletion_request%ROWTYPE;
  outcome text;
BEGIN
  SELECT request.* INTO confirmation FROM crossclause.integrity_deletion_request AS request
  WHERE (request.organisation_id, request.project_id, request.request_id) = (target_organisation, target_project, target_request)
  FOR UPDATE;
  IF NOT FOUND THEN RETURN 'missing'; END IF;

  SELECT result.decision INTO outcome FROM crossclause.integrity_deletion_outcome AS result
  WHERE (result.organisation_id, result.project_id, result.request_id) = (target_organisation, target_project, target_request);
  IF FOUND THEN RETURN outcome; END IF;

  outcome := 'cancelled';
  IF EXISTS (
    SELECT FROM crossclause.membership AS owner
    WHERE owner.organisation_id = target_organisation AND owner.account_id = confirmation.recorded_by
      AND owner.permission_role = 'owner' AND owner.revoked_at IS NULL
    FOR SHARE
  ) THEN
    -- These histories are append-only. Lock their writers until the current versions and the run are resolved.
    LOCK TABLE crossclause.project_retention_event, crossclause.project_preservation_hold_event IN SHARE MODE;
    PERFORM FROM crossclause.integrity_run AS run
    JOIN LATERAL (
      SELECT event.version, event.check_days FROM crossclause.project_retention_event AS event
      WHERE (event.organisation_id, event.project_id) = (target_organisation, target_project)
      ORDER BY event.version DESC LIMIT 1
    ) AS policy ON policy.version = confirmation.policy_version
    LEFT JOIN LATERAL (
      SELECT event.version, event.active FROM crossclause.project_preservation_hold_event AS event
      WHERE (event.organisation_id, event.project_id) = (target_organisation, target_project)
      ORDER BY event.version DESC LIMIT 1
    ) AS hold ON true
    WHERE (run.organisation_id, run.project_id, run.contract_id, run.run_id) =
          (target_organisation, target_project, confirmation.contract_id, confirmation.run_id)
      AND (run.snapshot_id, run.revision, run.updated_at) = (confirmation.snapshot_id, confirmation.revision, confirmation.completed_at)
      AND run.status = 'completed' AND hold.active IS NOT TRUE AND coalesce(hold.version, 0) = confirmation.hold_version
      AND run.updated_at <= statement_timestamp() - policy.check_days * interval '24 hours'
    FOR UPDATE OF run;

    IF FOUND THEN
      DELETE FROM crossclause.integrity_run_receipt AS receipt
      WHERE (receipt.organisation_id, receipt.project_id, receipt.contract_id, receipt.run_id) =
            (target_organisation, target_project, confirmation.contract_id, confirmation.run_id);
      UPDATE crossclause.integrity_run AS retry SET retry_of = NULL
      WHERE (retry.organisation_id, retry.project_id, retry.contract_id, retry.retry_of) =
            (target_organisation, target_project, confirmation.contract_id, confirmation.run_id);
      DELETE FROM crossclause.integrity_run AS run
      WHERE (run.organisation_id, run.project_id, run.contract_id, run.run_id) =
            (target_organisation, target_project, confirmation.contract_id, confirmation.run_id);
      IF NOT FOUND THEN RAISE EXCEPTION 'The locked integrity result could not be removed'; END IF;
      outcome := 'completed';
    END IF;
  END IF;

  INSERT INTO crossclause.integrity_deletion_outcome (organisation_id, project_id, request_id, decision)
  VALUES (target_organisation, target_project, target_request, outcome);
  RETURN outcome;
END
$$;

REVOKE ALL ON FUNCTION crossclause.complete_integrity_deletion(uuid, uuid, uuid) FROM PUBLIC;
