-- SPDX-License-Identifier: AGPL-3.0-only
\set project_purge_schema crossclause
\ir ../purge-project-data.sql
\unset project_purge_schema

CREATE TABLE crossclause.project_deletion_operation (
  organisation_id uuid NOT NULL,
  project_id uuid NOT NULL,
  request_id uuid NOT NULL,
  operation_id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  source_created_at timestamptz NOT NULL CHECK (isfinite(source_created_at)),
  decision text CHECK (decision IN ('cancelled', 'completed')),
  decided_at timestamptz,
  PRIMARY KEY (organisation_id, project_id, request_id),
  FOREIGN KEY (organisation_id, project_id, request_id) REFERENCES crossclause.project_deletion_request,
  CHECK ((decision IS NULL) = (decided_at IS NULL))
);

ALTER TABLE crossclause.project_deletion_operation ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.project_deletion_operation FORCE ROW LEVEL SECURITY;

CREATE FUNCTION crossclause.register_project_deletion(target_organisation uuid, target_project uuid, target_request uuid)
RETURNS TABLE (source_created_at timestamptz, operation_id uuid, decision text)
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
SET lock_timeout = '5s'
AS $$
BEGIN
  PERFORM FROM crossclause.project_deletion_request AS request
  WHERE (request.organisation_id, request.project_id, request.request_id) =
        (target_organisation, target_project, target_request)
  FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;

  INSERT INTO crossclause.project_deletion_operation (organisation_id, project_id, request_id, source_created_at)
  SELECT target_organisation, target_project, target_request, project.created_at
  FROM crossclause.project
  WHERE (organisation_id, project_id) = (target_organisation, target_project)
  ON CONFLICT (organisation_id, project_id, request_id) DO NOTHING;

  RETURN QUERY SELECT operation.source_created_at, operation.operation_id, operation.decision
  FROM crossclause.project_deletion_operation AS operation
  WHERE (operation.organisation_id, operation.project_id, operation.request_id) =
        (target_organisation, target_project, target_request);
END
$$;

CREATE FUNCTION crossclause.complete_project_deletion(target_organisation uuid, target_project uuid, target_request uuid)
RETURNS text LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
SET lock_timeout = '5s'
AS $$
DECLARE
  confirmation crossclause.project_deletion_request%ROWTYPE;
  operation crossclause.project_deletion_operation%ROWTYPE;
  result text := 'cancelled';
  eligible boolean;
  previous_organisation text;
  previous_actor text;
BEGIN
  IF current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'Project deletion requires a fresh snapshot after locking';
  END IF;
  -- Use the migration runner's lock so the project table catalogue stays stable.
  PERFORM pg_advisory_xact_lock(2083811305);

  SELECT request.* INTO confirmation FROM crossclause.project_deletion_request AS request
  WHERE (request.organisation_id, request.project_id, request.request_id) =
        (target_organisation, target_project, target_request)
  FOR UPDATE;
  IF NOT FOUND THEN RETURN 'missing'; END IF;

  SELECT registered.* INTO operation FROM crossclause.project_deletion_operation AS registered
  WHERE (registered.organisation_id, registered.project_id, registered.request_id) =
        (target_organisation, target_project, target_request)
  FOR UPDATE;
  IF NOT FOUND THEN RETURN 'missing'; END IF;
  IF operation.decision IS NOT NULL THEN RETURN operation.decision; END IF;

  IF EXISTS (
    SELECT FROM crossclause.membership AS owner
    WHERE owner.organisation_id = target_organisation AND owner.account_id = confirmation.recorded_by
      AND owner.permission_role = 'owner' AND owner.revoked_at IS NULL FOR SHARE
  ) THEN
    -- Other deletion commands take these locks before locking their target rows.
    LOCK TABLE crossclause.project_retention_event, crossclause.project_preservation_hold_event
      IN SHARE ROW EXCLUSIVE MODE;
    -- An archived project can still be exported. Freeze the reviewed inventory before its final comparison.
    LOCK TABLE crossclause.contract, crossclause.contract_revision, crossclause.contract_snapshot,
      crossclause.clause_note, crossclause.integrity_run, crossclause.contract_clause_search,
      crossclause.document_export_event, crossclause.project_client IN SHARE MODE;

    PERFORM FROM crossclause.project AS project
    WHERE (project.organisation_id, project.project_id, project.created_at) =
          (target_organisation, target_project, operation.source_created_at) FOR UPDATE;
    IF FOUND THEN
      previous_organisation := current_setting('crossclause.organisation_id', true);
      previous_actor := current_setting('crossclause.actor_id', true);
      PERFORM set_config('crossclause.organisation_id', target_organisation::text, true);
      PERFORM set_config('crossclause.actor_id', confirmation.recorded_by::text, true);
      SELECT EXISTS (
        SELECT FROM crossclause.project_deletion_review AS review
        WHERE (review.organisation_id, review.project_id, review.settings_version, review.archived_at,
               review.policy_version, review.hold_version, review.inventory) =
              (target_organisation, target_project, confirmation.settings_version, confirmation.archived_at,
               confirmation.policy_version, confirmation.hold_version, confirmation.inventory)
          AND review.review_at <= statement_timestamp()
      ) INTO eligible;
      PERFORM set_config('crossclause.organisation_id', coalesce(previous_organisation, ''), true);
      PERFORM set_config('crossclause.actor_id', coalesce(previous_actor, ''), true);

      IF eligible THEN
        IF NOT crossclause.purge_project_data(target_organisation, target_project, operation.source_created_at) THEN
          RAISE EXCEPTION 'The locked project could not be removed';
        END IF;
        result := 'completed';
      END IF;
    END IF;
  END IF;

  UPDATE crossclause.project_deletion_operation AS registered
  SET decision = result, decided_at = clock_timestamp()
  WHERE (registered.organisation_id, registered.project_id, registered.request_id) =
        (target_organisation, target_project, target_request);
  RETURN result;
END
$$;

REVOKE ALL ON FUNCTION crossclause.register_project_deletion(uuid, uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION crossclause.complete_project_deletion(uuid, uuid, uuid) FROM PUBLIC;
