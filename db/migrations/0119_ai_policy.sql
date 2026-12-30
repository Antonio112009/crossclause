-- SPDX-License-Identifier: AGPL-3.0-only
CREATE TABLE crossclause.ai_policy_version (
  organisation_id uuid NOT NULL REFERENCES crossclause.organisation,
  version integer NOT NULL CHECK (version > 0),
  actor_id uuid NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  enabled boolean NOT NULL,
  provider text NOT NULL CHECK (provider IN ('ollama', 'openai', 'anthropic', 'gemini', 'openrouter', 'compatible')),
  purposes text[] NOT NULL CHECK (purposes <@ ARRAY['chat', 'drafting', 'review', 'translation']),
  fields text[] NOT NULL CHECK (fields <@ ARRAY['question', 'clause', 'document']),
  project_ids uuid[] NOT NULL,
  -- Pair each approved ID with its creation time. Reusing a purged ID cannot restore a grant.
  project_created_at timestamptz[] NOT NULL,
  max_bytes integer NOT NULL CHECK (max_bytes BETWEEN 1 AND 1048576),
  retention_days integer NOT NULL CHECK (retention_days BETWEEN 0 AND 365),
  monthly_pence integer NOT NULL CHECK (monthly_pence BETWEEN 0 AND 100000000),
  run_pence integer NOT NULL CHECK (run_pence BETWEEN 0 AND monthly_pence),
  PRIMARY KEY (organisation_id, version),
  FOREIGN KEY (organisation_id, actor_id) REFERENCES crossclause.membership,
  CHECK (cardinality(project_ids) = cardinality(project_created_at)),
  CHECK (CASE WHEN enabled THEN cardinality(project_ids) > 0 AND cardinality(purposes) > 0 AND 'question' = ANY(fields)
    ELSE cardinality(project_ids) = 0 AND cardinality(purposes) = 0 AND cardinality(fields) = 0
      AND provider = 'ollama' AND max_bytes = 16384 AND retention_days = 0 AND monthly_pence = 0 AND run_pence = 0 END)
);

-- Organisation accounting survives project deletion. Never store a prompt, document, response or credential here.
CREATE TABLE crossclause.ai_budget_reservation (
  organisation_id uuid NOT NULL,
  request_id uuid NOT NULL,
  project_id uuid NOT NULL,
  actor_id uuid NOT NULL,
  policy_version integer NOT NULL,
  purpose text NOT NULL,
  fields text[] NOT NULL,
  request_bytes integer NOT NULL CHECK (request_bytes BETWEEN 1 AND 1048576),
  retention_days integer NOT NULL CHECK (retention_days BETWEEN 0 AND 365),
  reserved_at timestamptz NOT NULL,
  budget_month date GENERATED ALWAYS AS (date_trunc('month', reserved_at AT TIME ZONE 'UTC')::date) STORED,
  max_pence integer NOT NULL CHECK (max_pence BETWEEN 0 AND 100000000),
  actual_pence integer CHECK (actual_pence BETWEEN 0 AND max_pence),
  settled_at timestamptz,
  PRIMARY KEY (organisation_id, request_id),
  FOREIGN KEY (organisation_id, actor_id) REFERENCES crossclause.membership,
  FOREIGN KEY (organisation_id, policy_version) REFERENCES crossclause.ai_policy_version,
  CHECK ((actual_pence IS NULL) = (settled_at IS NULL))
);
CREATE INDEX ai_budget_by_month ON crossclause.ai_budget_reservation (organisation_id, budget_month);

ALTER TABLE crossclause.ai_policy_version ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.ai_policy_version FORCE ROW LEVEL SECURITY;
ALTER TABLE crossclause.ai_budget_reservation ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.ai_budget_reservation FORCE ROW LEVEL SECURITY;

CREATE POLICY ai_policy_owner_read ON crossclause.ai_policy_version FOR SELECT TO crossclause_app
  USING (EXISTS (SELECT FROM crossclause.membership AS owner
    WHERE owner.organisation_id = ai_policy_version.organisation_id AND owner.permission_role = 'owner' AND owner.revoked_at IS NULL));
CREATE POLICY ai_budget_owner_read ON crossclause.ai_budget_reservation FOR SELECT TO crossclause_app
  USING (EXISTS (SELECT FROM crossclause.membership AS owner
    WHERE owner.organisation_id = ai_budget_reservation.organisation_id AND owner.permission_role = 'owner' AND owner.revoked_at IS NULL));
GRANT SELECT ON crossclause.ai_policy_version, crossclause.ai_budget_reservation TO crossclause_app;

CREATE POLICY ai_policy_scoped_read ON crossclause.ai_policy_version FOR SELECT TO crossclause_migrator
  USING (organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid);
CREATE POLICY ai_policy_owner_append ON crossclause.ai_policy_version FOR INSERT TO crossclause_migrator
  WITH CHECK (crossclause.manages_project_access(organisation_id)
    AND actor_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid);
CREATE POLICY ai_budget_scoped_read ON crossclause.ai_budget_reservation FOR SELECT TO crossclause_migrator
  USING (organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid);
CREATE POLICY ai_budget_reserve ON crossclause.ai_budget_reservation FOR INSERT TO crossclause_migrator
  WITH CHECK (organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
    AND actor_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid);
CREATE POLICY ai_budget_settle ON crossclause.ai_budget_reservation FOR UPDATE TO crossclause_migrator
  USING (organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
    AND actor_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid AND actual_pence IS NULL)
  WITH CHECK (organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
    AND actor_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid AND actual_pence IS NOT NULL);

CREATE FUNCTION crossclause.save_ai_policy(target_organisation uuid, expected_version integer, allow_ai boolean,
  provider_name text, tasks text[], projects uuid[], inputs text[], byte_limit integer, retention integer,
  monthly_limit integer, run_limit integer)
RETURNS boolean LANGUAGE plpgsql STRICT SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $save$
DECLARE
  created timestamptz[];
BEGIN
  IF crossclause.manages_project_access(target_organisation) IS NOT TRUE OR expected_version NOT BETWEEN 0 AND 2147483646
    OR current_setting('transaction_isolation') <> 'read committed' THEN RETURN false; END IF;
  -- Share a lock with ownership transfers, policy replacement, reservations and settlement.
  PERFORM pg_advisory_xact_lock(hashtextextended('organisation-member-revocation:' || target_organisation::text, 0));
  IF crossclause.manages_project_access(target_organisation) IS NOT TRUE
    OR expected_version <> (SELECT coalesce(max(version), 0) FROM crossclause.ai_policy_version WHERE organisation_id = target_organisation)
    OR cardinality(projects) <> (SELECT count(DISTINCT id) FROM unnest(projects) AS item(id))
    OR cardinality(tasks) <> (SELECT count(DISTINCT task) FROM unnest(tasks) AS item(task))
    OR cardinality(inputs) <> (SELECT count(DISTINCT field) FROM unnest(inputs) AS item(field)) THEN RETURN false; END IF;

  SELECT ARRAY(
    SELECT project.created_at FROM unnest(projects) WITH ORDINALITY AS item(id, ordinal)
    JOIN crossclause.project AS project ON (project.organisation_id, project.project_id) = (target_organisation, item.id)
    WHERE project.archived_at IS NULL ORDER BY item.ordinal
  ) INTO created;
  IF cardinality(created) <> cardinality(projects) THEN RETURN false; END IF;

  INSERT INTO crossclause.ai_policy_version (organisation_id, version, actor_id, enabled, provider, purposes, project_ids,
    project_created_at, fields, max_bytes, retention_days, monthly_pence, run_pence)
  VALUES (target_organisation, expected_version + 1, nullif(current_setting('crossclause.actor_id', true), '')::uuid,
    allow_ai, provider_name, tasks, projects, created, inputs, byte_limit, retention, monthly_limit, run_limit);
  RETURN true;
END
$save$;

CREATE FUNCTION crossclause.project_ai_policy(target_organisation uuid, target_project uuid)
RETURNS TABLE (version integer, provider text, purposes text[], fields text[], max_bytes integer,
  retention_days integer, monthly_pence integer, run_pence integer)
LANGUAGE sql STABLE STRICT SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $policy$
  -- Select the latest decision first. Filtering before LIMIT could revive a superseded approval.
  SELECT latest.version, latest.provider, latest.purposes, latest.fields, latest.max_bytes,
    latest.retention_days, latest.monthly_pence, latest.run_pence
  FROM (
    SELECT * FROM crossclause.ai_policy_version AS decision
    WHERE decision.organisation_id = target_organisation ORDER BY decision.version DESC LIMIT 1
  ) AS latest
  JOIN crossclause.project AS project ON (project.organisation_id, project.project_id) = (latest.organisation_id, target_project)
    AND project.created_at = latest.project_created_at[array_position(latest.project_ids, target_project)]
  JOIN crossclause.membership AS member ON member.organisation_id = latest.organisation_id
    AND member.account_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
  WHERE latest.enabled AND project.archived_at IS NULL AND member.revoked_at IS NULL
    AND latest.organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
    AND (member.permission_role = 'owner' OR (member.permission_role = 'editor' AND EXISTS (
      SELECT FROM crossclause.project_grant AS access
      WHERE (access.organisation_id, access.project_id, access.account_id) =
        (target_organisation, target_project, member.account_id) AND access.revoked_at IS NULL
    )))
$policy$;

CREATE FUNCTION crossclause.reserve_ai_run(target_organisation uuid, target_project uuid, request_key uuid,
  expected_version integer, provider_name text, task text, inputs text[], request_size integer, retention integer, ceiling_pence integer)
RETURNS text LANGUAGE plpgsql STRICT SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $reserve$
DECLARE
  approval record;
  admitted_at timestamptz;
  committed bigint;
BEGIN
  -- The next query needs a fresh snapshot after waiting for a competing transaction to commit.
  IF target_organisation IS DISTINCT FROM nullif(current_setting('crossclause.organisation_id', true), '')::uuid
    OR current_setting('transaction_isolation') <> 'read committed' THEN RETURN 'denied'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('organisation-member-revocation:' || target_organisation::text, 0));
  SELECT * INTO approval FROM crossclause.project_ai_policy(target_organisation, target_project);
  IF NOT FOUND OR approval.version <> expected_version OR approval.provider <> provider_name
    OR NOT task = ANY(approval.purposes) OR NOT inputs <@ approval.fields OR NOT 'question' = ANY(inputs)
    OR cardinality(inputs) <> (SELECT count(DISTINCT field) FROM unnest(inputs) AS item(field))
    OR request_size NOT BETWEEN 1 AND approval.max_bytes OR retention NOT BETWEEN 0 AND approval.retention_days
    OR ceiling_pence < 0 THEN RETURN 'denied'; END IF;
  IF EXISTS (SELECT FROM crossclause.ai_budget_reservation
      WHERE organisation_id = target_organisation AND request_id = request_key) THEN RETURN 'duplicate'; END IF;

  admitted_at := clock_timestamp();
  IF ceiling_pence > 0 THEN
    IF ceiling_pence > approval.run_pence THEN RETURN 'budget'; END IF;
    SELECT coalesce(sum(coalesce(actual_pence, max_pence)), 0) INTO committed
    FROM crossclause.ai_budget_reservation WHERE organisation_id = target_organisation
      AND budget_month = date_trunc('month', admitted_at AT TIME ZONE 'UTC')::date;
    IF committed + ceiling_pence > approval.monthly_pence THEN RETURN 'budget'; END IF;
  END IF;

  INSERT INTO crossclause.ai_budget_reservation (organisation_id, request_id, project_id, actor_id, policy_version,
    purpose, fields, request_bytes, retention_days, reserved_at, max_pence)
  VALUES (target_organisation, request_key, target_project, nullif(current_setting('crossclause.actor_id', true), '')::uuid,
    expected_version, task, inputs, request_size, retention, admitted_at, ceiling_pence);
  RETURN 'reserved';
END
$reserve$;

-- An in-flight call can finish after revocation. Only the original caller can settle it, once.
CREATE FUNCTION crossclause.settle_ai_run(target_organisation uuid, target_project uuid, request_key uuid, charge integer)
RETURNS boolean LANGUAGE plpgsql STRICT SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $settle$
DECLARE
  caller uuid := nullif(current_setting('crossclause.actor_id', true), '')::uuid;
BEGIN
  IF target_organisation IS DISTINCT FROM nullif(current_setting('crossclause.organisation_id', true), '')::uuid
    OR caller IS NULL OR charge < 0 THEN RETURN false; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('organisation-member-revocation:' || target_organisation::text, 0));
  UPDATE crossclause.ai_budget_reservation SET actual_pence = charge, settled_at = clock_timestamp()
  WHERE (organisation_id, project_id, actor_id, request_id) = (target_organisation, target_project, caller, request_key)
    AND actual_pence IS NULL AND charge <= max_pence;
  RETURN FOUND OR EXISTS (SELECT FROM crossclause.ai_budget_reservation
    WHERE (organisation_id, project_id, actor_id, request_id) = (target_organisation, target_project, caller, request_key)
      AND actual_pence = charge);
END
$settle$;

REVOKE ALL ON FUNCTION crossclause.save_ai_policy FROM PUBLIC;
REVOKE ALL ON FUNCTION crossclause.project_ai_policy FROM PUBLIC;
REVOKE ALL ON FUNCTION crossclause.reserve_ai_run FROM PUBLIC;
REVOKE ALL ON FUNCTION crossclause.settle_ai_run FROM PUBLIC;
GRANT EXECUTE ON FUNCTION crossclause.save_ai_policy, crossclause.project_ai_policy,
  crossclause.reserve_ai_run, crossclause.settle_ai_run TO crossclause_app;

\set project_purge_schema crossclause
\ir ../purge-project-data.sql
\unset project_purge_schema
