-- SPDX-License-Identifier: AGPL-3.0-only
CREATE TABLE crossclause.agent_schedule (
  schedule_id uuid PRIMARY KEY,
  organisation_id uuid NOT NULL,
  project_id uuid NOT NULL,
  contract_id uuid NOT NULL,
  actor_id uuid NOT NULL DEFAULT nullif(current_setting('crossclause.actor_id', true), '')::uuid,
  conversation_id uuid NOT NULL,
  version integer NOT NULL CHECK (version > 0),
  enabled boolean NOT NULL DEFAULT true,
  sealed bytea NOT NULL CHECK (octet_length(sealed) BETWEEN 32 AND 65536),
  quiet_minutes integer NOT NULL CHECK (quiet_minutes IN (0,1,5,15,60)),
  edit_due timestamptz,
  next_run timestamptz,
  ticket uuid,
  claimed_at timestamptz,
  pending_id uuid,
  pending_reason text CHECK (pending_reason IN ('permission','threshold','budget','changed','unavailable')),
  pending_revision integer CHECK (pending_revision > 0),
  pending_max_pence integer CHECK (pending_max_pence >= 0),
  notice_at timestamptz,
  read_at timestamptz,
  last_at timestamptz,
  last_trigger text CHECK (last_trigger IN ('edit','timer','both')),
  last_job uuid,
  outcome text CHECK (outcome IN ('queued','pending','blocked','skipped','disabled')),
  CHECK ((ticket IS NULL) = (claimed_at IS NULL)),
  CHECK (num_nonnulls(pending_id, pending_reason, pending_revision, notice_at) IN (0,4)),
  CHECK (enabled OR num_nonnulls(edit_due, next_run, pending_id, ticket) = 0),
  UNIQUE (organisation_id, project_id, contract_id, actor_id),
  FOREIGN KEY (organisation_id, project_id, contract_id, actor_id, conversation_id)
    REFERENCES crossclause.document_conversation ON DELETE CASCADE
);
CREATE INDEX schedule_author ON crossclause.agent_schedule (organisation_id, actor_id);
CREATE INDEX schedule_due ON crossclause.agent_schedule (coalesce(edit_due, next_run))
  WHERE enabled AND pending_id IS NULL;

ALTER TABLE crossclause.agent_schedule ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.agent_schedule FORCE ROW LEVEL SECURITY;
CREATE POLICY schedule_author ON crossclause.agent_schedule FOR ALL TO crossclause_app USING (
  organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
  AND actor_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
  AND crossclause.can_edit_project(organisation_id, project_id)
);
CREATE POLICY schedule_maintenance ON crossclause.agent_schedule TO crossclause_migrator USING (true);
GRANT SELECT ON crossclause.agent_schedule TO crossclause_app;
GRANT INSERT (schedule_id, organisation_id, project_id, contract_id, conversation_id, version, sealed,
  quiet_minutes, next_run) ON crossclause.agent_schedule TO crossclause_app;
GRANT UPDATE (conversation_id, version, enabled, sealed, quiet_minutes, edit_due, next_run, ticket, claimed_at,
  pending_id, pending_reason, pending_revision, pending_max_pence, notice_at, read_at, last_at, last_trigger,
  last_job, outcome) ON crossclause.agent_schedule TO crossclause_app;

ALTER TABLE crossclause.background_task ADD COLUMN schedule_id uuid;
GRANT INSERT (schedule_id) ON crossclause.background_task TO crossclause_app;
CREATE UNIQUE INDEX one_live_schedule_job ON crossclause.background_task (schedule_id)
  WHERE schedule_id IS NOT NULL AND sealed IS NOT NULL;

-- Saves from any editor supersede pending decisions and pre-queue tickets.
-- Do no pricing or network work on the save path.
CREATE FUNCTION crossclause.schedule_saved_revision()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $save$
BEGIN
  UPDATE crossclause.agent_schedule SET
    edit_due = CASE WHEN quiet_minutes > 0 THEN clock_timestamp() + make_interval(mins => quiet_minutes) END,
    ticket = NULL, claimed_at = NULL, pending_id = NULL, pending_reason = NULL,
    pending_revision = NULL, pending_max_pence = NULL, notice_at = NULL, read_at = NULL,
    outcome = CASE WHEN pending_id IS NULL THEN outcome ELSE 'skipped' END
  WHERE (organisation_id, project_id, contract_id) = (NEW.organisation_id, NEW.project_id, NEW.contract_id)
    AND enabled AND (quiet_minutes > 0 OR pending_id IS NOT NULL OR ticket IS NOT NULL);
  RETURN NULL;
END
$save$;
REVOKE ALL ON FUNCTION crossclause.schedule_saved_revision() FROM PUBLIC;
CREATE TRIGGER schedule_saved_revision AFTER UPDATE OF head_revision ON crossclause.contract
  FOR EACH ROW WHEN (OLD.head_revision IS DISTINCT FROM NEW.head_revision)
  EXECUTE FUNCTION crossclause.schedule_saved_revision();

-- Even short-lived access changes between two worker polls must invalidate
-- standing permission. Archive restoration and reinvitation start with it off.
CREATE FUNCTION crossclause.withdraw_agent_schedules()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $withdraw$
DECLARE
  affected_project uuid;
  affected_actor uuid;
BEGIN
  IF TG_TABLE_NAME <> 'membership' THEN affected_project := NEW.project_id; END IF;
  IF TG_TABLE_NAME <> 'project' THEN affected_actor := NEW.account_id; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('schedule-access:' || NEW.organisation_id::text, 0));
  WITH withdrawn AS (
    UPDATE crossclause.agent_schedule SET enabled = false, version = version + 1, outcome = 'disabled',
      next_run = NULL, edit_due = NULL, ticket = NULL, claimed_at = NULL, pending_id = NULL,
      pending_revision = NULL, pending_reason = NULL, pending_max_pence = NULL, notice_at = NULL, read_at = NULL
    WHERE enabled AND organisation_id = NEW.organisation_id
      AND (affected_project IS NULL OR project_id = affected_project)
      AND (affected_actor IS NULL OR actor_id = affected_actor)
    RETURNING schedule_id
  )
  UPDATE crossclause.background_task SET updated_at = clock_timestamp(),
    state = CASE WHEN state IN ('queued','paused') THEN 'cancelled' ELSE 'cancelling' END,
    sealed = CASE WHEN state NOT IN ('queued','paused') THEN sealed END,
    ticket = CASE WHEN state NOT IN ('queued','paused') THEN ticket END,
    claimed_at = CASE WHEN state NOT IN ('queued','paused') THEN claimed_at END
  WHERE schedule_id IN (SELECT schedule_id FROM withdrawn) AND sealed IS NOT NULL;
  RETURN NULL;
END
$withdraw$;
REVOKE ALL ON FUNCTION crossclause.withdraw_agent_schedules() FROM PUBLIC;
CREATE TRIGGER schedule_archive AFTER UPDATE OF archived_at ON crossclause.project
  FOR EACH ROW WHEN (NEW.archived_at IS NOT NULL AND OLD.archived_at IS NULL)
  EXECUTE FUNCTION crossclause.withdraw_agent_schedules();
CREATE TRIGGER schedule_grant AFTER UPDATE OF revoked_at ON crossclause.project_grant
  FOR EACH ROW WHEN (NEW.revoked_at IS NOT NULL AND OLD.revoked_at IS NULL)
  EXECUTE FUNCTION crossclause.withdraw_agent_schedules();
CREATE TRIGGER schedule_member AFTER UPDATE OF revoked_at, permission_role ON crossclause.membership
  FOR EACH ROW WHEN (NEW.revoked_at IS NOT NULL OR OLD.permission_role IS DISTINCT FROM NEW.permission_role)
  EXECUTE FUNCTION crossclause.withdraw_agent_schedules();

-- A due timer waits for a simultaneous edit burst to settle. Leave a single
-- unresolved decision in the inbox and a single job in the queue per rule.
CREATE FUNCTION crossclause.claim_agent_schedule()
RETURNS TABLE (payload bytea, lease uuid)
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $claim$
  WITH pick AS (
    SELECT s.schedule_id FROM crossclause.agent_schedule s
    WHERE nullif(current_setting('crossclause.actor_id', true), '') IS NULL
      AND nullif(current_setting('crossclause.organisation_id', true), '') IS NULL
      AND s.enabled AND s.pending_id IS NULL AND coalesce(s.edit_due, s.next_run) <= statement_timestamp()
      AND (s.ticket IS NULL OR s.claimed_at < statement_timestamp() - interval '60 seconds')
      AND NOT EXISTS (SELECT FROM crossclause.background_task j WHERE j.schedule_id = s.schedule_id AND j.sealed IS NOT NULL)
    ORDER BY coalesce(s.edit_due, s.next_run), s.schedule_id LIMIT 1 FOR UPDATE OF s SKIP LOCKED
  )
  UPDATE crossclause.agent_schedule s SET ticket = gen_random_uuid(), claimed_at = clock_timestamp()
  FROM pick WHERE s.schedule_id = pick.schedule_id RETURNING s.sealed, s.ticket
$claim$;
REVOKE ALL ON FUNCTION crossclause.claim_agent_schedule() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION crossclause.claim_agent_schedule() TO crossclause_app;

-- A worker that cannot recover the author context must withdraw the grant.
CREATE FUNCTION crossclause.stop_schedule_ticket(token uuid)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $stop$
  UPDATE crossclause.agent_schedule SET enabled = false, outcome = 'disabled',
    ticket = NULL, claimed_at = NULL, next_run = NULL, edit_due = NULL, version = version + 1
  WHERE ticket = token AND pending_id IS NULL
    AND nullif(current_setting('crossclause.actor_id', true), '') IS NULL
    AND nullif(current_setting('crossclause.organisation_id', true), '') IS NULL
$stop$;
REVOKE ALL ON FUNCTION crossclause.stop_schedule_ticket(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION crossclause.stop_schedule_ticket(uuid) TO crossclause_app;

\set project_purge_schema crossclause
\ir ../purge-project-data.sql
\unset project_purge_schema
