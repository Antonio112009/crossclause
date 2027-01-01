-- SPDX-License-Identifier: AGPL-3.0-only
CREATE TABLE crossclause.playbook_watch (
  organisation_id uuid NOT NULL,
  project_id uuid NOT NULL,
  contract_id uuid NOT NULL,
  actor_id uuid NOT NULL DEFAULT nullif(current_setting('crossclause.actor_id', true), '')::uuid,
  playbook_id uuid NOT NULL,
  playbook_version integer NOT NULL CHECK (playbook_version > 0),
  client_id uuid,
  version integer NOT NULL CHECK (version > 0),
  enabled boolean NOT NULL DEFAULT true,
  sealed bytea NOT NULL CHECK (octet_length(sealed) BETWEEN 32 AND 16384),
  runs integer NOT NULL CHECK (runs IN (1, 3, 5, 10)),
  remaining integer NOT NULL CHECK (remaining BETWEEN 0 AND runs),
  run_pence integer NOT NULL CHECK (run_pence BETWEEN 0 AND 100000000),
  due_at timestamptz,
  next_revision integer CHECK (next_revision > 0),
  ticket uuid,
  claimed_at timestamptz,
  claimed_revision integer CHECK (claimed_revision > 0),
  outcome text NOT NULL DEFAULT 'waiting' CHECK (outcome IN ('waiting', 'completed', 'disabled', 'exhausted',
    'budget', 'changed', 'unavailable', 'uncertain', 'invalidAnswer', 'withheld', 'skipped')),
  charge integer CHECK (charge >= 0),
  last_revision integer CHECK (last_revision > 0),
  result bytea CHECK (octet_length(result) BETWEEN 32 AND 262144),
  CHECK ((last_revision IS NULL) = (result IS NULL)),
  CHECK ((next_revision IS NULL) = (due_at IS NULL)),
  CHECK (num_nonnulls(ticket, claimed_at, claimed_revision) IN (0,3)),
  CHECK (enabled OR num_nonnulls(due_at, ticket) = 0),
  PRIMARY KEY (organisation_id, project_id, contract_id, actor_id),
  FOREIGN KEY (organisation_id, project_id, contract_id) REFERENCES crossclause.contract ON DELETE CASCADE,
  FOREIGN KEY (organisation_id, actor_id, playbook_id) REFERENCES crossclause.agent_playbook ON DELETE CASCADE
);
CREATE INDEX playbook_watch_due ON crossclause.playbook_watch (due_at) WHERE enabled AND ticket IS NULL;
CREATE INDEX playbook_watch_lease ON crossclause.playbook_watch (claimed_at) WHERE ticket IS NOT NULL;

ALTER TABLE crossclause.playbook_watch ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.playbook_watch FORCE ROW LEVEL SECURITY;
CREATE POLICY watch_author ON crossclause.playbook_watch FOR ALL TO crossclause_app USING (
  organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
  AND actor_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
  AND crossclause.can_edit_project(organisation_id, project_id)
);
CREATE POLICY watch_maintenance ON crossclause.playbook_watch TO crossclause_migrator USING (true);
GRANT SELECT ON crossclause.playbook_watch TO crossclause_app;
GRANT INSERT (organisation_id, project_id, contract_id, playbook_id, playbook_version, client_id,
  version, sealed, runs, remaining, run_pence) ON crossclause.playbook_watch TO crossclause_app;
GRANT UPDATE (playbook_id, playbook_version, client_id, version, enabled, sealed, runs, remaining, run_pence,
  due_at, next_revision, ticket, claimed_at, claimed_revision, outcome, charge, last_revision, result)
  ON crossclause.playbook_watch TO crossclause_app;

-- Colleagues can reschedule a check by saving, without reading its inputs.
-- Keep any lease separate so that a slow response cannot consume a later edit.
CREATE FUNCTION crossclause.watch_saved_revision()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $save$
BEGIN
  UPDATE crossclause.playbook_watch SET
    due_at = clock_timestamp() + interval '60 seconds', next_revision = NEW.head_revision
  WHERE (organisation_id, project_id, contract_id) = (NEW.organisation_id, NEW.project_id, NEW.contract_id)
    AND enabled AND remaining > 0;
  RETURN NULL;
END
$save$;
REVOKE ALL ON FUNCTION crossclause.watch_saved_revision() FROM PUBLIC;
CREATE TRIGGER watch_saved_revision AFTER UPDATE OF head_revision ON crossclause.contract
  FOR EACH ROW WHEN (OLD.head_revision IS DISTINCT FROM NEW.head_revision)
  EXECUTE FUNCTION crossclause.watch_saved_revision();

-- Invalidate grants even when rights or a client link are restored before
-- the next poll. Do not keep results that rely on withdrawn private facts.
CREATE FUNCTION crossclause.withdraw_playbook_watches()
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
  RETURN NULL;
END
$withdraw$;
REVOKE ALL ON FUNCTION crossclause.withdraw_playbook_watches() FROM PUBLIC;
CREATE TRIGGER watch_archive AFTER UPDATE OF archived_at ON crossclause.project
  FOR EACH ROW WHEN (NEW.archived_at IS NOT NULL AND OLD.archived_at IS NULL)
  EXECUTE FUNCTION crossclause.withdraw_playbook_watches();
CREATE TRIGGER watch_grant AFTER UPDATE OF revoked_at ON crossclause.project_grant
  FOR EACH ROW WHEN (NEW.revoked_at IS NOT NULL AND OLD.revoked_at IS NULL)
  EXECUTE FUNCTION crossclause.withdraw_playbook_watches();
CREATE TRIGGER watch_member AFTER UPDATE OF revoked_at, permission_role ON crossclause.membership
  FOR EACH ROW WHEN (NEW.revoked_at IS NOT NULL OR OLD.permission_role IS DISTINCT FROM NEW.permission_role)
  EXECUTE FUNCTION crossclause.withdraw_playbook_watches();
CREATE TRIGGER watch_playbook AFTER UPDATE ON crossclause.agent_playbook
  FOR EACH ROW EXECUTE FUNCTION crossclause.withdraw_playbook_watches();
CREATE TRIGGER watch_client AFTER DELETE ON crossclause.project_client
  FOR EACH ROW EXECUTE FUNCTION crossclause.withdraw_playbook_watches();
CREATE TRIGGER watch_policy AFTER INSERT ON crossclause.ai_policy_version
  FOR EACH ROW EXECUTE FUNCTION crossclause.withdraw_playbook_watches();
CREATE TRIGGER watch_factor AFTER UPDATE OF two_factor_required ON crossclause.organisation
  FOR EACH ROW WHEN (NEW.two_factor_required IS DISTINCT FROM OLD.two_factor_required)
  EXECUTE FUNCTION crossclause.withdraw_playbook_watches();

-- An unscoped worker receives only an opaque payload and a single-use lease.
-- An interrupted worker might already have spent money. Never reclaim a lease.
CREATE FUNCTION crossclause.claim_playbook_watch()
RETURNS TABLE (payload bytea, lease uuid, revision integer)
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $claim$
  UPDATE crossclause.playbook_watch SET enabled = false, outcome = 'uncertain',
    due_at = NULL, next_revision = NULL, ticket = NULL, claimed_at = NULL, claimed_revision = NULL
  WHERE ticket IS NOT NULL AND claimed_at < statement_timestamp() - interval '5 minutes'
    AND nullif(current_setting('crossclause.actor_id', true), '') IS NULL
    AND nullif(current_setting('crossclause.organisation_id', true), '') IS NULL;
  WITH pick AS (
    SELECT w.organisation_id, w.project_id, w.contract_id, w.actor_id FROM crossclause.playbook_watch w
    WHERE nullif(current_setting('crossclause.actor_id', true), '') IS NULL
      AND nullif(current_setting('crossclause.organisation_id', true), '') IS NULL
      AND w.enabled AND w.remaining > 0 AND w.ticket IS NULL AND w.due_at <= statement_timestamp()
    ORDER BY w.due_at LIMIT 1 FOR UPDATE OF w SKIP LOCKED
  )
  UPDATE crossclause.playbook_watch w SET ticket = gen_random_uuid(), claimed_at = clock_timestamp(),
    claimed_revision = w.next_revision, due_at = NULL, next_revision = NULL, charge = NULL
  FROM pick p WHERE (w.organisation_id, w.project_id, w.contract_id, w.actor_id)
    = (p.organisation_id, p.project_id, p.contract_id, p.actor_id)
  RETURNING w.sealed, w.ticket, w.claimed_revision
$claim$;
REVOKE ALL ON FUNCTION crossclause.claim_playbook_watch() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION crossclause.claim_playbook_watch() TO crossclause_app;

CREATE FUNCTION crossclause.stop_playbook_watch(token uuid)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $stop$
  UPDATE crossclause.playbook_watch SET enabled = false, outcome = 'uncertain',
    due_at = NULL, next_revision = NULL, ticket = NULL, claimed_at = NULL, claimed_revision = NULL
  WHERE ticket = token
    AND nullif(current_setting('crossclause.actor_id', true), '') IS NULL
    AND nullif(current_setting('crossclause.organisation_id', true), '') IS NULL
$stop$;
REVOKE ALL ON FUNCTION crossclause.stop_playbook_watch(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION crossclause.stop_playbook_watch(uuid) TO crossclause_app;

\set project_purge_schema crossclause
\ir ../purge-project-data.sql
\unset project_purge_schema
