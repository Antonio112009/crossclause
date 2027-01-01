-- SPDX-License-Identifier: AGPL-3.0-only
-- The allowance and lease belong to a project rule. Each agreement has at
-- most one queued revision, even while an earlier revision is being checked.
CREATE TABLE crossclause.playbook_automation (
  organisation_id uuid NOT NULL,
  project_id uuid NOT NULL,
  actor_id uuid NOT NULL DEFAULT nullif(current_setting('crossclause.actor_id', true), '')::uuid,
  playbook_id uuid NOT NULL,
  playbook_version integer NOT NULL CHECK (playbook_version > 0),
  client_id uuid,
  sample_project_id uuid,
  version integer NOT NULL CHECK (version > 0),
  enabled boolean NOT NULL DEFAULT true,
  sealed bytea NOT NULL CHECK (octet_length(sealed) BETWEEN 32 AND 16384),
  runs integer NOT NULL CHECK (runs IN (1, 5, 10, 25, 50)),
  remaining integer NOT NULL CHECK (remaining BETWEEN 0 AND runs),
  run_pence integer NOT NULL CHECK (run_pence BETWEEN 0 AND 100000000),
  spent_pence bigint NOT NULL DEFAULT 0 CHECK (spent_pence >= 0),
  outcome text NOT NULL DEFAULT 'waiting' CHECK (outcome IN ('waiting', 'completed', 'disabled', 'exhausted',
    'budget', 'changed', 'unavailable', 'uncertain', 'invalidAnswer', 'withheld', 'skipped', 'empty')),
  last_contract_id uuid,
  last_revision integer CHECK (last_revision > 0),
  ticket uuid,
  claimed_at timestamptz,
  claimed_contract_id uuid,
  claimed_revision integer CHECK (claimed_revision > 0),
  CHECK ((last_contract_id IS NULL) = (last_revision IS NULL)),
  CHECK (NOT enabled OR sample_project_id IS NOT NULL),
  CHECK (num_nonnulls(ticket, claimed_at, claimed_contract_id, claimed_revision) IN (0,4)),
  CHECK (enabled OR ticket IS NULL OR outcome = 'disabled'),
  PRIMARY KEY (organisation_id, project_id, actor_id, playbook_id),
  FOREIGN KEY (organisation_id, project_id) REFERENCES crossclause.project ON DELETE CASCADE,
  FOREIGN KEY (organisation_id, actor_id, playbook_id) REFERENCES crossclause.agent_playbook ON DELETE CASCADE
);
CREATE UNIQUE INDEX playbook_automation_ticket ON crossclause.playbook_automation (ticket) WHERE ticket IS NOT NULL;
CREATE INDEX playbook_automation_lease ON crossclause.playbook_automation (claimed_at) WHERE ticket IS NOT NULL;

CREATE TABLE crossclause.playbook_queue (
  organisation_id uuid NOT NULL,
  project_id uuid NOT NULL,
  actor_id uuid NOT NULL,
  playbook_id uuid NOT NULL,
  contract_id uuid NOT NULL,
  revision integer NOT NULL CHECK (revision > 0),
  due_at timestamptz NOT NULL,
  PRIMARY KEY (organisation_id, project_id, actor_id, playbook_id, contract_id),
  FOREIGN KEY (organisation_id, project_id, actor_id, playbook_id) REFERENCES crossclause.playbook_automation ON DELETE CASCADE,
  FOREIGN KEY (organisation_id, project_id, contract_id) REFERENCES crossclause.contract ON DELETE CASCADE
);
CREATE INDEX playbook_queue_due ON crossclause.playbook_queue (due_at);

ALTER TABLE crossclause.playbook_automation ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.playbook_automation FORCE ROW LEVEL SECURITY;
ALTER TABLE crossclause.playbook_queue ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.playbook_queue FORCE ROW LEVEL SECURITY;
CREATE POLICY automation_author ON crossclause.playbook_automation FOR ALL TO crossclause_app USING (
  organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
  AND actor_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
  AND crossclause.can_edit_project(organisation_id, project_id)
);
CREATE POLICY queue_author ON crossclause.playbook_queue FOR ALL TO crossclause_app USING (
  organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
  AND actor_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
  AND crossclause.can_edit_project(organisation_id, project_id)
);
CREATE POLICY automation_maintenance ON crossclause.playbook_automation TO crossclause_migrator USING (true);
CREATE POLICY queue_maintenance ON crossclause.playbook_queue TO crossclause_migrator USING (true);
GRANT SELECT ON crossclause.playbook_automation TO crossclause_app;
GRANT INSERT (organisation_id, project_id, playbook_id, playbook_version, client_id, sample_project_id,
  version, sealed, runs, remaining, run_pence) ON crossclause.playbook_automation TO crossclause_app;
GRANT UPDATE (playbook_version, client_id, sample_project_id, version, enabled, sealed, runs, remaining, run_pence, spent_pence,
  outcome, last_contract_id, last_revision, ticket, claimed_at, claimed_contract_id, claimed_revision)
  ON crossclause.playbook_automation TO crossclause_app;
GRANT SELECT, DELETE, UPDATE (due_at) ON crossclause.playbook_queue TO crossclause_app;

-- The existing record policies also protect the author's inbox metadata.
ALTER TABLE crossclause.playbook_record
  ADD COLUMN risk_event_id uuid,
  ADD COLUMN risk_at timestamptz,
  ADD COLUMN risk_read_at timestamptz,
  ADD COLUMN risk_count integer CHECK (risk_count > 0),
  ADD CHECK (num_nonnulls(risk_event_id, risk_at, risk_count) IN (0,3)),
  ADD CHECK (risk_read_at IS NULL OR risk_event_id IS NOT NULL);
GRANT INSERT (risk_event_id, risk_at, risk_read_at, risk_count),
  UPDATE (risk_event_id, risk_at, risk_read_at, risk_count) ON crossclause.playbook_record TO crossclause_app;

-- A replacement grant is prospective. Never inherit the previous queue.
CREATE FUNCTION crossclause.clear_playbook_queue()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $clear$
BEGIN
  DELETE FROM crossclause.playbook_queue
  WHERE (organisation_id, project_id, actor_id, playbook_id) =
        (OLD.organisation_id, OLD.project_id, OLD.actor_id, OLD.playbook_id);
  RETURN NULL;
END
$clear$;
REVOKE ALL ON FUNCTION crossclause.clear_playbook_queue() FROM PUBLIC;
CREATE TRIGGER clear_playbook_queue AFTER UPDATE OF enabled, version ON crossclause.playbook_automation
  FOR EACH ROW WHEN (NOT NEW.enabled OR OLD.version IS DISTINCT FROM NEW.version)
  EXECUTE FUNCTION crossclause.clear_playbook_queue();

-- The existing head-change trigger and the new creation trigger share one
-- path, including saves by colleagues who cannot inspect the author's rules.
CREATE OR REPLACE FUNCTION crossclause.watch_saved_revision()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $save$
DECLARE
  rule record;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    UPDATE crossclause.playbook_watch SET
      due_at = clock_timestamp() + interval '60 seconds', next_revision = NEW.head_revision
    WHERE (organisation_id, project_id, contract_id) = (NEW.organisation_id, NEW.project_id, NEW.contract_id)
      AND enabled AND remaining > 0;
  END IF;

  -- Serialise queue changes with consent replacement and claim in the same
  -- order. An active individual monitor covers its own playbook first.
  FOR rule IN
    SELECT actor_id, playbook_id, playbook_version FROM crossclause.playbook_automation
    WHERE (organisation_id, project_id) = (NEW.organisation_id, NEW.project_id)
      AND enabled AND remaining > 0
    ORDER BY actor_id, playbook_id FOR UPDATE
  LOOP
    IF EXISTS (
      SELECT FROM crossclause.playbook_watch
      WHERE (organisation_id, project_id, contract_id, actor_id, playbook_id, playbook_version) =
            (NEW.organisation_id, NEW.project_id, NEW.contract_id, rule.actor_id, rule.playbook_id, rule.playbook_version)
        AND enabled AND remaining > 0
    ) THEN
      DELETE FROM crossclause.playbook_queue
      WHERE (organisation_id, project_id, actor_id, playbook_id, contract_id) =
            (NEW.organisation_id, NEW.project_id, rule.actor_id, rule.playbook_id, NEW.contract_id);
    ELSE
      INSERT INTO crossclause.playbook_queue (organisation_id, project_id, actor_id, playbook_id, contract_id, revision, due_at)
      VALUES (NEW.organisation_id, NEW.project_id, rule.actor_id, rule.playbook_id, NEW.contract_id, NEW.head_revision,
        clock_timestamp() + interval '60 seconds')
      ON CONFLICT (organisation_id, project_id, actor_id, playbook_id, contract_id) DO UPDATE
        SET revision = excluded.revision, due_at = excluded.due_at;
    END IF;
  END LOOP;

  IF TG_OP = 'UPDATE' THEN
    UPDATE crossclause.playbook_record SET pending = NULL,
      risk_event_id = NULL, risk_at = NULL, risk_read_at = NULL, risk_count = NULL
    WHERE (organisation_id, project_id, contract_id) = (NEW.organisation_id, NEW.project_id, NEW.contract_id)
      AND (pending IS NOT NULL OR risk_event_id IS NOT NULL);
  END IF;
  RETURN NULL;
END
$save$;
CREATE TRIGGER watch_contract_created AFTER INSERT ON crossclause.contract
  FOR EACH ROW EXECUTE FUNCTION crossclause.watch_saved_revision();

-- All withdrawal triggers from 0145 also retire the matching project grants.
CREATE OR REPLACE FUNCTION crossclause.withdraw_playbook_watches()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $withdraw$
DECLARE
  org uuid;
  project uuid;
  author uuid;
  book uuid;
  customer uuid;
BEGIN
  IF TG_TABLE_NAME = 'project_client' THEN
    org := OLD.organisation_id;
    project := OLD.project_id;
    customer := OLD.client_id;
  ELSE
    org := NEW.organisation_id;
    IF TG_TABLE_NAME IN ('membership', 'project', 'project_grant') THEN
      PERFORM pg_advisory_xact_lock(hashtextextended('schedule-access:' || org::text, 0));
      IF TG_TABLE_NAME <> 'membership' THEN project := NEW.project_id; END IF;
      IF TG_TABLE_NAME <> 'project' THEN author := NEW.account_id; END IF;
    ELSIF TG_TABLE_NAME = 'agent_playbook' THEN
      author := NEW.actor_id;
      book := NEW.playbook_id;
    END IF;
  END IF;
  UPDATE crossclause.playbook_watch SET enabled = false, version = version + 1, outcome = 'changed',
    due_at = NULL, next_revision = NULL, ticket = NULL, claimed_at = NULL, claimed_revision = NULL,
    result = NULL, last_revision = NULL
  WHERE organisation_id = org AND (enabled OR result IS NOT NULL)
    AND (project IS NULL OR project_id = project) AND (author IS NULL OR actor_id = author)
    AND (book IS NULL OR playbook_id = book) AND (customer IS NULL OR client_id = customer);
  UPDATE crossclause.playbook_automation SET enabled = false, version = version + 1, outcome = 'changed',
    ticket = NULL, claimed_at = NULL, claimed_contract_id = NULL, claimed_revision = NULL,
    client_id = NULL, sample_project_id = NULL, last_contract_id = NULL, last_revision = NULL
  WHERE organisation_id = org
    AND (project IS NULL OR project_id = project OR sample_project_id = project) AND (author IS NULL OR actor_id = author)
    AND (book IS NULL OR playbook_id = book) AND (customer IS NULL OR client_id = customer);
  DELETE FROM crossclause.playbook_record
  WHERE organisation_id = org AND (project IS NULL OR project_id = project)
    AND (author IS NULL OR actor_id = author) AND (book IS NULL OR playbook_id = book)
    AND (customer IS NULL OR client_id = customer);
  RETURN NULL;
END
$withdraw$;

-- Lock the project rule and its oldest due agreement together. A worker
-- receives only the encrypted grant and a token for the scoped lookup.
CREATE FUNCTION crossclause.claim_playbook_automation()
RETURNS TABLE (payload bytea, lease uuid)
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $claim$
  UPDATE crossclause.playbook_automation SET enabled = false, outcome = 'uncertain',
    last_contract_id = claimed_contract_id, last_revision = claimed_revision, remaining = greatest(0, remaining - 1),
    ticket = NULL, claimed_at = NULL, claimed_contract_id = NULL, claimed_revision = NULL
  WHERE ticket IS NOT NULL AND claimed_at < statement_timestamp() - interval '5 minutes'
    AND nullif(current_setting('crossclause.actor_id', true), '') IS NULL
    AND nullif(current_setting('crossclause.organisation_id', true), '') IS NULL;
  WITH pick AS (
    SELECT q.organisation_id, q.project_id, q.actor_id, q.playbook_id, q.contract_id
    FROM crossclause.playbook_automation a JOIN crossclause.playbook_queue q
      USING (organisation_id, project_id, actor_id, playbook_id)
    WHERE nullif(current_setting('crossclause.actor_id', true), '') IS NULL
      AND nullif(current_setting('crossclause.organisation_id', true), '') IS NULL
      AND a.enabled AND a.remaining > 0 AND a.ticket IS NULL AND q.due_at <= statement_timestamp()
    ORDER BY q.due_at, q.contract_id LIMIT 1 FOR UPDATE OF a, q SKIP LOCKED
  ), taken AS (
    DELETE FROM crossclause.playbook_queue q USING pick p
    WHERE (q.organisation_id, q.project_id, q.actor_id, q.playbook_id, q.contract_id) =
          (p.organisation_id, p.project_id, p.actor_id, p.playbook_id, p.contract_id)
    RETURNING q.organisation_id, q.project_id, q.actor_id, q.playbook_id, q.contract_id, q.revision
  )
  UPDATE crossclause.playbook_automation a SET ticket = gen_random_uuid(), claimed_at = clock_timestamp(),
    claimed_contract_id = t.contract_id, claimed_revision = t.revision
  FROM taken t WHERE (a.organisation_id, a.project_id, a.actor_id, a.playbook_id) =
                     (t.organisation_id, t.project_id, t.actor_id, t.playbook_id)
  RETURNING a.sealed, a.ticket
$claim$;
REVOKE ALL ON FUNCTION crossclause.claim_playbook_automation() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION crossclause.claim_playbook_automation() TO crossclause_app;

CREATE FUNCTION crossclause.stop_playbook_automation(token uuid)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $stop$
  UPDATE crossclause.playbook_automation SET enabled = false, outcome = 'uncertain',
    last_contract_id = claimed_contract_id, last_revision = claimed_revision, remaining = greatest(0, remaining - 1),
    ticket = NULL, claimed_at = NULL, claimed_contract_id = NULL, claimed_revision = NULL
  WHERE ticket = token
    AND nullif(current_setting('crossclause.actor_id', true), '') IS NULL
    AND nullif(current_setting('crossclause.organisation_id', true), '') IS NULL
$stop$;
REVOKE ALL ON FUNCTION crossclause.stop_playbook_automation(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION crossclause.stop_playbook_automation(uuid) TO crossclause_app;

\set project_purge_schema crossclause
\ir ../purge-project-data.sql
\unset project_purge_schema
