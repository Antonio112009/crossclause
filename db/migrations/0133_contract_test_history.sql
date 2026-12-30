-- SPDX-License-Identifier: AGPL-3.0-only
-- Keep the order separate from the protected results. An author can clear
-- or rotate older runs after losing access to a linked project, but cannot
-- read their contents or mistake an earlier visible run for the latest one.
CREATE TABLE crossclause.contract_test_run_slot (
  organisation_id uuid NOT NULL,
  project_id uuid NOT NULL,
  contract_id uuid NOT NULL,
  actor_id uuid NOT NULL DEFAULT nullif(current_setting('crossclause.actor_id', true), '')::uuid,
  test_id uuid NOT NULL,
  run_id uuid NOT NULL DEFAULT gen_random_uuid(),
  position bigint GENERATED ALWAYS AS IDENTITY,
  ai boolean NOT NULL,
  PRIMARY KEY (organisation_id, project_id, contract_id, actor_id, test_id, run_id),
  FOREIGN KEY (organisation_id, project_id, contract_id, actor_id, test_id)
    REFERENCES crossclause.contract_test ON DELETE CASCADE
);
ALTER TABLE crossclause.contract_test_run_slot ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.contract_test_run_slot FORCE ROW LEVEL SECURITY;
CREATE POLICY contract_test_slot_author ON crossclause.contract_test_run_slot FOR ALL TO crossclause_app
  USING (
    organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
    AND actor_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
    AND crossclause.can_edit_project(organisation_id, project_id)
  );
GRANT SELECT, DELETE ON crossclause.contract_test_run_slot TO crossclause_app;
GRANT INSERT (organisation_id, project_id, contract_id, test_id, ai)
  ON crossclause.contract_test_run_slot TO crossclause_app;

CREATE TABLE crossclause.contract_test_run (
  organisation_id uuid NOT NULL,
  project_id uuid NOT NULL,
  contract_id uuid NOT NULL,
  actor_id uuid NOT NULL DEFAULT nullif(current_setting('crossclause.actor_id', true), '')::uuid,
  test_id uuid NOT NULL,
  run_id uuid NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  version integer NOT NULL CHECK (version > 0),
  definition jsonb NOT NULL,
  before_pins jsonb NOT NULL,
  after_pins jsonb NOT NULL CHECK ((
    jsonb_typeof(after_pins) = 'array' AND jsonb_array_length(after_pins) BETWEEN 1 AND 100
    AND octet_length(after_pins::text) <= 32768
    AND (after_pins->0->>'projectId')::uuid = project_id
    AND (after_pins->0->>'contractId')::uuid = contract_id
  ) IS TRUE),
  revision integer GENERATED ALWAYS AS ((after_pins->0->>'revision')::integer) STORED NOT NULL,
  fingerprint text NOT NULL CHECK (fingerprint ~ '^[a-f0-9]{64}$'),
  evaluation jsonb CHECK (evaluation IS NULL OR (
    jsonb_typeof(evaluation) = 'object' AND octet_length(evaluation::text) <= 524288
    AND evaluation - ARRAY['assessment','model','pence','citations'] = '{}'::jsonb
    AND jsonb_typeof(evaluation->'assessment') = 'object'
    AND jsonb_typeof(evaluation->'model') = 'string'
    AND jsonb_typeof(evaluation->'pence') = 'number'
    AND jsonb_typeof(evaluation->'citations') = 'array'
  ) IS TRUE),
  PRIMARY KEY (organisation_id, project_id, contract_id, actor_id, test_id, run_id),
  FOREIGN KEY (organisation_id, project_id, contract_id, actor_id, test_id, run_id)
    REFERENCES crossclause.contract_test_run_slot ON DELETE CASCADE
);
ALTER TABLE crossclause.contract_test_run ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.contract_test_run FORCE ROW LEVEL SECURITY;
-- Each saved revision must still be the original generation, including
-- references which occur on only one side of a comparison.
CREATE POLICY contract_test_run_sources ON crossclause.contract_test_run FOR ALL TO crossclause_app
  USING (
    organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
    AND actor_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
    AND crossclause.can_edit_project(organisation_id, project_id)
    AND NOT EXISTS (
      SELECT FROM jsonb_to_recordset(before_pins || after_pins)
        AS pin("projectId" uuid, "contractId" uuid, revision integer, "requestId" uuid)
      WHERE NOT EXISTS (
        SELECT FROM crossclause.contract c
        JOIN crossclause.contract_revision r USING (organisation_id, project_id, contract_id)
        WHERE (c.organisation_id, c.project_id, c.contract_id, r.revision, r.request_id)
          = (contract_test_run.organisation_id, pin."projectId", pin."contractId", pin.revision, pin."requestId")
          AND c.head_revision >= r.revision AND crossclause.can_edit_project(c.organisation_id, c.project_id)
      )
    )
  );
CREATE POLICY contract_test_run_snapshot ON crossclause.contract_test_run AS RESTRICTIVE FOR INSERT TO crossclause_app
  WITH CHECK (EXISTS (
    SELECT FROM crossclause.contract_test t
    WHERE (t.organisation_id, t.project_id, t.contract_id, t.actor_id, t.test_id, t.version)
      = (contract_test_run.organisation_id, contract_test_run.project_id, contract_test_run.contract_id,
         contract_test_run.actor_id, contract_test_run.test_id, contract_test_run.version)
      AND t.definition = contract_test_run.definition AND t.pins = contract_test_run.before_pins
  ));
GRANT SELECT ON crossclause.contract_test_run TO crossclause_app;
GRANT INSERT (organisation_id, project_id, contract_id, test_id, run_id, version,
  definition, before_pins, after_pins, fingerprint, evaluation)
  ON crossclause.contract_test_run TO crossclause_app;

\set project_purge_schema crossclause
\ir ../purge-project-data.sql
\unset project_purge_schema
