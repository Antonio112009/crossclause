-- SPDX-License-Identifier: AGPL-3.0-only
-- Keep private facts separate from shared rules, chat turns and model results.
CREATE TABLE crossclause.contract_test (
  organisation_id uuid NOT NULL,
  project_id uuid NOT NULL,
  contract_id uuid NOT NULL,
  actor_id uuid NOT NULL DEFAULT nullif(current_setting('crossclause.actor_id', true), '')::uuid,
  test_id uuid NOT NULL DEFAULT gen_random_uuid(),
  slot smallint NOT NULL CHECK (slot BETWEEN 1 AND 20),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  definition jsonb NOT NULL CHECK ((
    jsonb_typeof(definition) = 'object' AND octet_length(definition::text) <= 65536
    AND definition - ARRAY['title', 'role', 'clause', 'expectation', 'facts', 'baseline'] = '{}'::jsonb
    AND jsonb_typeof(definition->'title') = 'string' AND jsonb_typeof(definition->'clause') = 'string'
    AND jsonb_typeof(definition->'expectation') = 'string' AND definition->>'role' IN ('supplier', 'client')
    AND jsonb_typeof(definition->'facts') = 'array' AND jsonb_array_length(definition->'facts') BETWEEN 1 AND 8
    AND jsonb_typeof(definition->'baseline') = 'number'
  ) IS TRUE),
  baseline integer GENERATED ALWAYS AS ((definition->>'baseline')::integer) STORED NOT NULL,
  -- A linked project's deletion must remain possible. Its immutable revision
  -- references are checked again on use and never hold a copy of its wording.
  pins jsonb NOT NULL CHECK ((
    jsonb_typeof(pins) = 'array' AND jsonb_array_length(pins) BETWEEN 1 AND 100
    AND octet_length(pins::text) <= 32768
    AND (pins->0->>'projectId')::uuid = project_id AND (pins->0->>'contractId')::uuid = contract_id
    AND pins->0->'revision' = definition->'baseline'
  ) IS TRUE),
  PRIMARY KEY (organisation_id, project_id, contract_id, actor_id, test_id),
  UNIQUE (organisation_id, project_id, contract_id, actor_id, slot),
  FOREIGN KEY (organisation_id, actor_id) REFERENCES crossclause.membership,
  FOREIGN KEY (organisation_id, project_id, contract_id, baseline) REFERENCES crossclause.contract_revision
);

ALTER TABLE crossclause.contract_test ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.contract_test FORCE ROW LEVEL SECURITY;
CREATE POLICY contract_test_private ON crossclause.contract_test FOR ALL TO crossclause_app
  USING (
    organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
    AND actor_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
    AND crossclause.can_edit_project(organisation_id, project_id)
  );

CREATE FUNCTION crossclause.check_contract_test() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $check$
BEGIN
  IF EXISTS (SELECT FROM jsonb_array_elements(NEW.definition->'facts') fact WHERE (
      jsonb_typeof(fact) = 'object' AND fact - ARRAY['party', 'kind', 'text', 'source'] = '{}'::jsonb
      AND fact->>'party' IN ('company', 'client') AND fact->>'kind' IN ('confirmed', 'unknown', 'hypothetical')
      AND jsonb_typeof(fact->'text') = 'string' AND jsonb_typeof(fact->'source') = 'string'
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
REVOKE ALL ON FUNCTION crossclause.check_contract_test() FROM PUBLIC;
CREATE TRIGGER check_contract_test BEFORE INSERT OR UPDATE ON crossclause.contract_test
  FOR EACH ROW EXECUTE FUNCTION crossclause.check_contract_test();

GRANT SELECT, DELETE ON crossclause.contract_test TO crossclause_app;
GRANT INSERT (organisation_id, project_id, contract_id, slot, definition, pins) ON crossclause.contract_test TO crossclause_app;
GRANT UPDATE (definition, pins) ON crossclause.contract_test TO crossclause_app;

\set project_purge_schema crossclause
\ir ../purge-project-data.sql
\unset project_purge_schema
