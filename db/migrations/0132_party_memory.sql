-- SPDX-License-Identifier: AGPL-3.0-only
-- A null client denotes the editor's company profile. These entries are
-- deliberately independent of a project and of snapshots in existing tests.
CREATE TABLE crossclause.party_memory (
  organisation_id uuid NOT NULL,
  actor_id uuid NOT NULL DEFAULT nullif(current_setting('crossclause.actor_id', true), '')::uuid,
  client_id uuid,
  fact_id uuid NOT NULL DEFAULT gen_random_uuid(),
  slot smallint NOT NULL CHECK (slot BETWEEN 1 AND 100),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  kind text NOT NULL CHECK (kind IN ('confirmed', 'unknown', 'hypothetical')),
  statement text NOT NULL CHECK (char_length(btrim(statement)) BETWEEN 1 AND 400),
  source text NOT NULL CHECK (char_length(source) <= 200),
  PRIMARY KEY (organisation_id, actor_id, fact_id),
  UNIQUE NULLS NOT DISTINCT (organisation_id, actor_id, client_id, slot),
  FOREIGN KEY (organisation_id, actor_id) REFERENCES crossclause.membership,
  FOREIGN KEY (organisation_id, client_id) REFERENCES crossclause.organisation_client
);

ALTER TABLE crossclause.party_memory ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.party_memory FORCE ROW LEVEL SECURITY;
CREATE POLICY party_memory_private ON crossclause.party_memory FOR ALL TO crossclause_app
  USING (
    organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
    AND actor_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
    AND EXISTS (
      SELECT FROM crossclause.contract c
      WHERE c.organisation_id = party_memory.organisation_id
        AND c.project_id = nullif(current_setting('crossclause.memory_project_id', true), '')::uuid
        AND c.contract_id = nullif(current_setting('crossclause.memory_contract_id', true), '')::uuid
        AND crossclause.can_edit_project(c.organisation_id, c.project_id)
        AND (party_memory.client_id IS NULL OR EXISTS (
          SELECT FROM crossclause.project_client pc
          WHERE (pc.organisation_id, pc.project_id, pc.client_id) =
                (c.organisation_id, c.project_id, party_memory.client_id)
        ))
    )
  );

CREATE FUNCTION crossclause.advance_party_memory() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $advance$
BEGIN
  NEW.version := OLD.version + 1;
  NEW.updated_at := clock_timestamp();
  RETURN NEW;
END
$advance$;
REVOKE ALL ON FUNCTION crossclause.advance_party_memory() FROM PUBLIC;
CREATE TRIGGER advance_party_memory BEFORE UPDATE ON crossclause.party_memory
  FOR EACH ROW EXECUTE FUNCTION crossclause.advance_party_memory();

GRANT SELECT, DELETE ON crossclause.party_memory TO crossclause_app;
GRANT INSERT (organisation_id, client_id, slot, kind, statement, source) ON crossclause.party_memory TO crossclause_app;
GRANT UPDATE (kind, statement, source) ON crossclause.party_memory TO crossclause_app;

-- An optional versioned reference accompanies a private snapshot. It must
-- outlive deletion of the reusable entry without following later edits.
CREATE OR REPLACE FUNCTION crossclause.check_contract_test() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $check$
BEGIN
  IF EXISTS (SELECT FROM jsonb_array_elements(NEW.definition->'facts') fact WHERE (
      jsonb_typeof(fact) = 'object' AND fact - ARRAY['party', 'kind', 'text', 'source', 'memory'] = '{}'::jsonb
      AND fact->>'party' IN ('company', 'client') AND fact->>'kind' IN ('confirmed', 'unknown', 'hypothetical')
      AND jsonb_typeof(fact->'text') = 'string' AND jsonb_typeof(fact->'source') = 'string'
      AND (NOT (fact ? 'memory') OR (
        jsonb_typeof(fact->'memory') = 'object' AND (fact->'memory') - ARRAY['id', 'version'] = '{}'::jsonb
        AND jsonb_typeof(fact->'memory'->'id') = 'string'
        AND pg_input_is_valid(fact->'memory'->>'id', 'uuid')
        AND jsonb_typeof(fact->'memory'->'version') = 'number'
        AND fact->'memory'->>'version' ~ '^[1-9][0-9]{0,9}$'
        AND (fact->'memory'->>'version')::numeric <= 2147483647
      ))
    ) IS NOT TRUE)
    OR EXISTS (SELECT FROM jsonb_array_elements(NEW.pins) pin WHERE (
      jsonb_typeof(pin) = 'object' AND pin - ARRAY['projectId', 'contractId', 'revision', 'requestId'] = '{}'::jsonb
      AND (pin->>'projectId')::uuid IS NOT NULL AND (pin->>'contractId')::uuid IS NOT NULL
      AND (pin->>'requestId')::uuid IS NOT NULL AND jsonb_typeof(pin->'revision') = 'number'
      AND (pin->>'revision')::integer > 0
    ) IS NOT TRUE)
  THEN RAISE check_violation USING MESSAGE = 'Invalid contract test'; END IF;
  IF TG_OP = 'UPDATE' THEN
    NEW.version := OLD.version + 1;
    NEW.updated_at := clock_timestamp();
  END IF;
  RETURN NEW;
END
$check$;
