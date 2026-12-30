-- SPDX-License-Identifier: AGPL-3.0-only
-- A null route preserves the original model choices for existing grants.
ALTER TABLE crossclause.ai_policy_version
  DROP CONSTRAINT ai_policy_version_fields_check,
  ADD CONSTRAINT ai_policy_version_fields_check CHECK (fields <@ ARRAY['question', 'clause', 'document', 'history']),
  ADD COLUMN routes jsonb CHECK (routes IS NULL OR (enabled AND provider IN ('openai', 'compatible') AND jsonb_typeof(routes) = 'object'));

-- Old calls retain unknown usage. As with project IDs, the contract reference
-- survives deletion and must match the creation time before showing a name.
ALTER TABLE crossclause.ai_budget_reservation
  ADD COLUMN contract_id uuid,
  ADD COLUMN contract_created_at timestamptz,
  ADD COLUMN route_id text CHECK (route_id IN ('gpt-6.2-sol', 'gpt-6.3-astra') OR route_id COLLATE "C" ~ '^compatible-[a-f0-9]{64}$'),
  ADD COLUMN provider_label text CHECK (char_length(provider_label) BETWEEN 1 AND 60 AND btrim(provider_label) <> ''),
  ADD COLUMN reasoning_depth text CHECK (reasoning_depth IN ('auto', 'low', 'medium', 'high')),
  ADD COLUMN requested_model text CHECK (requested_model COLLATE "C" ~ '^[A-Za-z0-9][A-Za-z0-9._:/+-]{0,127}$'),
  ADD COLUMN pence_per_dollar integer CHECK (pence_per_dollar BETWEEN 1 AND 999),
  ADD COLUMN returned_model text,
  ADD COLUMN input_tokens integer CHECK (input_tokens BETWEEN 1 AND request_bytes + 512),
  ADD COLUMN output_tokens integer CHECK (output_tokens BETWEEN 1 AND 2048),
  ADD COLUMN cached_tokens integer,
  ADD CHECK (num_nonnulls(contract_id, contract_created_at, requested_model, pence_per_dollar,
    route_id, provider_label, reasoning_depth) IN (0, 7)),
  ADD CHECK (num_nonnulls(returned_model, input_tokens, output_tokens) IN (0, 3)),
  ADD CHECK (returned_model IS NULL OR (requested_model IS NOT NULL AND requested_model = returned_model AND actual_pence IS NOT NULL)),
  ADD CHECK (cached_tokens IS NULL OR (input_tokens IS NOT NULL AND cached_tokens BETWEEN 0 AND input_tokens));

-- Replace each entry point, leaving no older overload that could skip the new checks.
DROP FUNCTION crossclause.reserve_ai_run;
DROP FUNCTION crossclause.settle_ai_run;
DROP FUNCTION crossclause.project_ai_policy;
DROP FUNCTION crossclause.save_ai_policy;

CREATE FUNCTION crossclause.save_ai_policy(target_organisation uuid, expected_version integer, allow_ai boolean,
  provider_name text, tasks text[], projects uuid[], inputs text[], byte_limit integer, retention integer,
  monthly_limit integer, run_limit integer, model_routes jsonb DEFAULT NULL)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $save$
DECLARE
  created timestamptz[];
  choices text[];
  permitted text[];
BEGIN
  IF num_nulls(target_organisation, expected_version, allow_ai, provider_name, tasks, projects, inputs, byte_limit,
       retention, monthly_limit, run_limit) > 0 OR expected_version NOT BETWEEN 0 AND 2147483646
    OR crossclause.manages_project_access(target_organisation) IS NOT TRUE
    OR current_setting('transaction_isolation') <> 'read committed' THEN RETURN false; END IF;
  IF model_routes IS NOT NULL THEN
    IF NOT allow_ai OR provider_name NOT IN ('openai', 'compatible') OR jsonb_typeof(model_routes) <> 'object'
      THEN RETURN false; END IF;
    IF model_routes - ARRAY['defaultModel', 'overrides', 'choices', 'defaultDepth', 'depths'] <> '{}'::jsonb
      OR jsonb_typeof(model_routes->'defaultModel') IS DISTINCT FROM 'string'
      OR jsonb_typeof(model_routes->'overrides') IS DISTINCT FROM 'object'
      OR jsonb_typeof(model_routes->'choices') <> 'array' OR jsonb_typeof(model_routes->'depths') <> 'object'
      OR (model_routes ? 'defaultDepth' AND coalesce(model_routes->>'defaultDepth', '') NOT IN ('auto', 'low', 'medium', 'high'))
      THEN RETURN false; END IF;
    -- A compatible destination always requires explicit opt-in, even as a task default.
    IF jsonb_array_length(model_routes->'choices') > 26 THEN RETURN false; END IF;
    choices := ARRAY(SELECT jsonb_array_elements_text(model_routes->'choices'));
    permitted := CASE WHEN provider_name = 'openai' THEN ARRAY['gpt-6.2-sol', 'gpt-6.3-astra'] ELSE ARRAY[]::text[] END;
    IF cardinality(choices) <> (SELECT count(DISTINCT id) FROM unnest(choices) AS choice(id))
      OR EXISTS (SELECT FROM unnest(choices) AS choice(id)
        WHERE NOT id = ANY(permitted) AND id COLLATE "C" !~ '^compatible-[a-f0-9]{64}$')
      THEN RETURN false; END IF;
    permitted := permitted || choices;
    IF NOT (model_routes->>'defaultModel') = ANY(permitted) THEN RETURN false; END IF;
    IF EXISTS (SELECT FROM jsonb_each_text(model_routes->'overrides') AS route(task, model)
      WHERE route.task NOT IN ('chat', 'drafting', 'review', 'translation')
        OR NOT coalesce(route.model, '') = ANY(permitted)) THEN RETURN false; END IF;
    IF EXISTS (SELECT FROM jsonb_each_text(model_routes->'depths') AS setting(task, depth)
      WHERE setting.task NOT IN ('chat', 'drafting', 'review', 'translation')
        OR coalesce(setting.depth, '') NOT IN ('auto', 'low', 'medium', 'high')) THEN RETURN false; END IF;
  END IF;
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
    project_created_at, fields, max_bytes, retention_days, monthly_pence, run_pence, routes)
  VALUES (target_organisation, expected_version + 1, nullif(current_setting('crossclause.actor_id', true), '')::uuid,
    allow_ai, provider_name, tasks, projects, created, inputs, byte_limit, retention, monthly_limit, run_limit, model_routes);
  RETURN true;
END
$save$;

CREATE FUNCTION crossclause.project_ai_policy(target_organisation uuid, target_project uuid)
RETURNS TABLE (version integer, provider text, purposes text[], fields text[], max_bytes integer,
  retention_days integer, monthly_pence integer, run_pence integer, routes jsonb)
LANGUAGE sql STABLE STRICT SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $policy$
  -- Select the latest decision first. Filtering before LIMIT could revive a superseded approval.
  SELECT latest.version, latest.provider, latest.purposes, latest.fields, latest.max_bytes,
    latest.retention_days, latest.monthly_pence, latest.run_pence, latest.routes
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
  expected_version integer, provider_name text, task text, inputs text[], request_size integer, retention integer, ceiling_pence integer,
  target_contract uuid DEFAULT NULL, contract_created timestamptz DEFAULT NULL,
  model_name text DEFAULT NULL, exchange_rate integer DEFAULT NULL, route_name text DEFAULT NULL,
  destination_label text DEFAULT NULL, depth text DEFAULT NULL)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $reserve$
DECLARE
  approval record;
  admitted_at timestamptz;
  committed bigint;
  listed boolean;
  selected_route text := coalesce(route_name, model_name);
BEGIN
  -- The next query needs a fresh snapshot after waiting for a competing transaction to commit.
  IF num_nulls(target_organisation, target_project, request_key, expected_version, provider_name, task, inputs,
       request_size, retention, ceiling_pence) > 0
    OR num_nonnulls(target_contract, contract_created, model_name, exchange_rate) NOT IN (0, 4)
    OR (model_name IS NULL AND num_nonnulls(route_name, destination_label, depth) <> 0)
    OR target_organisation IS DISTINCT FROM nullif(current_setting('crossclause.organisation_id', true), '')::uuid
    OR current_setting('transaction_isolation') <> 'read committed' THEN RETURN 'denied'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('organisation-member-revocation:' || target_organisation::text, 0));
  SELECT * INTO approval FROM crossclause.project_ai_policy(target_organisation, target_project);
  IF NOT FOUND OR approval.version <> expected_version OR approval.provider <> provider_name
    OR NOT task = ANY(approval.purposes) OR NOT inputs <@ approval.fields OR NOT 'question' = ANY(inputs)
    OR cardinality(inputs) <> (SELECT count(DISTINCT field) FROM unnest(inputs) AS item(field))
    OR request_size NOT BETWEEN 1 AND approval.max_bytes OR retention NOT BETWEEN 0 AND approval.retention_days
    OR ceiling_pence < 0 THEN RETURN 'denied'; END IF;
  IF model_name IS NOT NULL THEN
    destination_label := coalesce(destination_label, 'OpenAI');
    depth := coalesce(depth, 'auto');
    IF approval.provider NOT IN ('openai', 'compatible') OR exchange_rate NOT BETWEEN 1 AND 999
      OR model_name COLLATE "C" !~ '^[A-Za-z0-9][A-Za-z0-9._:/+-]{0,127}$'
      OR char_length(destination_label) NOT BETWEEN 1 AND 60 OR btrim(destination_label) = ''
      OR destination_label ~ '[[:cntrl:]]' OR depth NOT IN ('auto', 'low', 'medium', 'high') THEN RETURN 'denied'; END IF;
    listed := coalesce((approval.routes->'choices') ? selected_route, false);
    IF selected_route IN ('gpt-6.2-sol', 'gpt-6.3-astra') THEN
      IF approval.provider <> 'openai' OR selected_route <> model_name OR destination_label <> 'OpenAI'
        OR (NOT listed AND selected_route <> coalesce(approval.routes->'overrides'->>task, approval.routes->>'defaultModel',
          CASE WHEN task = 'review' THEN 'gpt-6.3-astra' ELSE 'gpt-6.2-sol' END)) THEN RETURN 'denied'; END IF;
    ELSIF NOT listed OR selected_route COLLATE "C" !~ '^compatible-[a-f0-9]{64}$' THEN RETURN 'denied'; END IF;
  END IF;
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
    purpose, fields, request_bytes, retention_days, reserved_at, max_pence,
    contract_id, contract_created_at, requested_model, pence_per_dollar, route_id, provider_label, reasoning_depth)
  VALUES (target_organisation, request_key, target_project, nullif(current_setting('crossclause.actor_id', true), '')::uuid,
    expected_version, task, inputs, request_size, retention, admitted_at, ceiling_pence,
    target_contract, contract_created, model_name, exchange_rate, selected_route, destination_label, depth);
  RETURN 'reserved';
END
$reserve$;

-- An in-flight call can finish after revocation. Only the original caller can settle it, once.
CREATE FUNCTION crossclause.settle_ai_run(target_organisation uuid, target_project uuid, request_key uuid, charge integer,
  response_model text DEFAULT NULL, reported_input integer DEFAULT NULL, reported_output integer DEFAULT NULL,
  reported_cached integer DEFAULT NULL)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $settle$
DECLARE
  caller uuid := nullif(current_setting('crossclause.actor_id', true), '')::uuid;
BEGIN
  IF num_nulls(target_organisation, target_project, request_key, charge, caller) > 0 OR charge < 0
    OR target_organisation IS DISTINCT FROM nullif(current_setting('crossclause.organisation_id', true), '')::uuid
    OR num_nonnulls(response_model, reported_input, reported_output) NOT IN (0, 3)
    OR (reported_cached IS NOT NULL AND (reported_input IS NULL OR reported_cached NOT BETWEEN 0 AND reported_input))
    THEN RETURN false; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('organisation-member-revocation:' || target_organisation::text, 0));
  UPDATE crossclause.ai_budget_reservation SET actual_pence = charge, settled_at = clock_timestamp(),
    returned_model = response_model, input_tokens = reported_input, output_tokens = reported_output, cached_tokens = reported_cached
  WHERE (organisation_id, project_id, actor_id, request_id) = (target_organisation, target_project, caller, request_key)
    AND actual_pence IS NULL AND charge <= max_pence
    -- A confirmed cancellation before dispatch has no provider receipt.
    AND ((response_model IS NULL AND (requested_model IS NULL OR charge = 0))
      OR (response_model = requested_model AND reported_input BETWEEN 1 AND request_bytes + 512
        AND reported_output BETWEEN 1 AND 2048));
  RETURN FOUND OR EXISTS (SELECT FROM crossclause.ai_budget_reservation
    WHERE (organisation_id, project_id, actor_id, request_id) = (target_organisation, target_project, caller, request_key)
      AND actual_pence = charge AND returned_model IS NOT DISTINCT FROM response_model
      AND input_tokens IS NOT DISTINCT FROM reported_input AND output_tokens IS NOT DISTINCT FROM reported_output
      AND cached_tokens IS NOT DISTINCT FROM reported_cached);
END
$settle$;

REVOKE ALL ON FUNCTION crossclause.save_ai_policy FROM PUBLIC;
REVOKE ALL ON FUNCTION crossclause.project_ai_policy FROM PUBLIC;
REVOKE ALL ON FUNCTION crossclause.reserve_ai_run FROM PUBLIC;
REVOKE ALL ON FUNCTION crossclause.settle_ai_run FROM PUBLIC;
GRANT EXECUTE ON FUNCTION crossclause.save_ai_policy, crossclause.project_ai_policy,
  crossclause.reserve_ai_run, crossclause.settle_ai_run TO crossclause_app;
