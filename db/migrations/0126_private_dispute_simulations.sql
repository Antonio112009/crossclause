-- SPDX-License-Identifier: AGPL-3.0-only
-- Keep proceedings outside model chat history and pin them to the version of
-- the agreement that both parties received, even after a later save.
CREATE TABLE crossclause.dispute_simulation (
  organisation_id uuid NOT NULL,
  project_id uuid NOT NULL,
  contract_id uuid NOT NULL,
  actor_id uuid NOT NULL DEFAULT nullif(current_setting('crossclause.actor_id', true), '')::uuid,
  conversation_id uuid NOT NULL,
  simulation_id uuid NOT NULL,
  revision integer NOT NULL,
  started_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  state jsonb NOT NULL CHECK ((
    jsonb_typeof(state) = 'object' AND octet_length(state::text) <= 1048576
    AND lower(state->>'id') = simulation_id::text
    AND state->'revision' = to_jsonb(revision)
    AND jsonb_typeof(state->'version') = 'number' AND (state->>'version')::integer > 0
    AND jsonb_typeof(state->'setup') = 'object'
    AND jsonb_typeof(state->'statements') = 'array'
    AND jsonb_typeof(state->'charges') = 'array'
  ) IS TRUE),
  PRIMARY KEY (organisation_id, project_id, contract_id, actor_id, conversation_id, simulation_id),
  FOREIGN KEY (organisation_id, project_id, contract_id, actor_id, conversation_id)
    REFERENCES crossclause.document_conversation,
  FOREIGN KEY (organisation_id, project_id, contract_id, revision)
    REFERENCES crossclause.contract_revision
);

ALTER TABLE crossclause.dispute_simulation ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.dispute_simulation FORCE ROW LEVEL SECURITY;

CREATE POLICY dispute_simulation_private ON crossclause.dispute_simulation FOR ALL TO crossclause_app
  USING (
    organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
    AND actor_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
    AND crossclause.can_edit_project(organisation_id, project_id)
    AND EXISTS (SELECT FROM crossclause.project_ai_policy(organisation_id, project_id)
      WHERE 'review' = ANY(purposes) AND fields @> ARRAY['question', 'document', 'history'])
  );

CREATE POLICY dispute_simulation_start ON crossclause.dispute_simulation AS RESTRICTIVE FOR INSERT TO crossclause_app
  WITH CHECK (
    state->'version' = '1'::jsonb AND state->'charges' = '[]'::jsonb AND state->'statements' = '[]'::jsonb
    AND NOT state ?| ARRAY['assessment', 'pendingUntil', 'stopped']
    AND EXISTS (SELECT FROM crossclause.contract AS c
      WHERE (c.organisation_id, c.project_id, c.contract_id, c.head_revision)
        = (dispute_simulation.organisation_id, dispute_simulation.project_id,
           dispute_simulation.contract_id, dispute_simulation.revision))
  );

GRANT SELECT ON crossclause.dispute_simulation TO crossclause_app;
GRANT INSERT (organisation_id, project_id, contract_id, conversation_id, simulation_id, revision, state)
  ON crossclause.dispute_simulation TO crossclause_app;
GRANT UPDATE (state) ON crossclause.dispute_simulation TO crossclause_app;

-- A settled call can outlive an interrupted stage. Match receipts to the
-- editor's own case without granting editors access to the organisation ledger.
CREATE POLICY dispute_simulation_receipts ON crossclause.dispute_simulation FOR SELECT TO crossclause_migrator
  USING (
    organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
    AND actor_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
    AND EXISTS (SELECT FROM crossclause.project_ai_policy(organisation_id, project_id)
      WHERE 'review' = ANY(purposes) AND fields @> ARRAY['question', 'document', 'history'])
  );

CREATE FUNCTION crossclause.simulation_receipts(target_organisation uuid, target_project uuid,
  target_contract uuid, target_conversation uuid)
RETURNS TABLE (request_id uuid, actual_pence integer)
LANGUAGE sql STABLE STRICT SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $receipts$
  SELECT r.request_id, r.actual_pence
  FROM crossclause.dispute_simulation AS s
  CROSS JOIN LATERAL jsonb_array_elements(s.state->'charges') AS charge
  JOIN crossclause.ai_budget_reservation AS r
    ON (r.organisation_id, r.project_id, r.contract_id, r.actor_id, r.request_id) =
       (s.organisation_id, s.project_id, s.contract_id, s.actor_id, (charge->>'id')::uuid)
  WHERE (s.organisation_id, s.project_id, s.contract_id, s.conversation_id) =
        (target_organisation, target_project, target_contract, target_conversation)
    AND s.actor_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
    AND charge->>'status' IN ('pending', 'uncertain') AND r.purpose = 'review' AND r.actual_pence IS NOT NULL
$receipts$;

REVOKE ALL ON FUNCTION crossclause.simulation_receipts FROM PUBLIC;
GRANT EXECUTE ON FUNCTION crossclause.simulation_receipts TO crossclause_app;

\set project_purge_schema crossclause
\ir ../purge-project-data.sql
\unset project_purge_schema
