-- SPDX-License-Identifier: AGPL-3.0-only
-- Extend the existing test validator. Only the IDs of confirmations actually
-- followed belong in the revision pins. Missing semantic means none for all
-- baselines saved before this migration.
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
      jsonb_typeof(pin) = 'object' AND pin - ARRAY['projectId', 'contractId', 'revision', 'requestId', 'semantic'] = '{}'::jsonb
      AND (pin->>'projectId')::uuid IS NOT NULL AND (pin->>'contractId')::uuid IS NOT NULL
      AND (pin->>'requestId')::uuid IS NOT NULL AND jsonb_typeof(pin->'revision') = 'number'
      AND (pin->>'revision')::integer > 0
      AND (NOT (pin ? 'semantic') OR CASE WHEN jsonb_typeof(pin->'semantic') = 'array' THEN
        jsonb_array_length(pin->'semantic') BETWEEN 1 AND 200
        AND NOT EXISTS (
          SELECT FROM jsonb_array_elements(pin->'semantic') AS entry(id)
          WHERE jsonb_typeof(id) <> 'string' OR NOT pg_input_is_valid(id #>> '{}', 'uuid')
        )
        ELSE false END)
    ) IS NOT TRUE)
  THEN RAISE check_violation USING MESSAGE = 'Invalid contract test'; END IF;
  IF TG_OP = 'UPDATE' THEN
    NEW.version := OLD.version + 1;
    NEW.updated_at := clock_timestamp();
  END IF;
  RETURN NEW;
END
$check$;
