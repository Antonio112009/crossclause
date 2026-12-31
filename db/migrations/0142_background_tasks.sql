-- SPDX-License-Identifier: AGPL-3.0-only
CREATE TABLE crossclause.background_task (
  job_id uuid PRIMARY KEY,
  organisation_id uuid NOT NULL,
  project_id uuid NOT NULL,
  contract_id uuid NOT NULL,
  actor_id uuid NOT NULL DEFAULT nullif(current_setting('crossclause.actor_id', true), '')::uuid,
  conversation_id uuid NOT NULL,
  revision integer NOT NULL CHECK (revision > 0),
  kind text NOT NULL CHECK (kind IN ('repair', 'recheck', 'plan')),
  steps text[] NOT NULL,
  request_ids uuid[] NOT NULL CHECK (cardinality(request_ids) BETWEEN 1 AND 8),
  max_pence integer NOT NULL CHECK (max_pence >= 0),
  done integer NOT NULL DEFAULT 0 CHECK (done BETWEEN 0 AND cardinality(request_ids)),
  state text NOT NULL DEFAULT 'queued' CHECK (state IN
    ('queued','running','pausing','paused','cancelling','cancelled','completed','stopped')),
  reason text CHECK (reason IN ('expired','stale','denied','budget','interrupted','failed')),
  attention boolean NOT NULL DEFAULT false,
  notice_at timestamptz,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL,
  sealed bytea CHECK (octet_length(sealed) BETWEEN 32 AND 524288),
  ticket uuid,
  claimed_at timestamptz,
  CHECK ((ticket IS NULL) = (claimed_at IS NULL)),
  CHECK ((sealed IS NULL) = (state IN ('cancelled','completed','stopped'))),
  CHECK (CASE WHEN kind = 'plan' THEN cardinality(steps) = cardinality(request_ids)
    ELSE cardinality(steps) = 0 AND request_ids = ARRAY[job_id] END),
  FOREIGN KEY (organisation_id, project_id, contract_id, actor_id, conversation_id)
    REFERENCES crossclause.document_conversation ON DELETE CASCADE
);

CREATE INDEX background_by_author ON crossclause.background_task (organisation_id, actor_id, project_id);
CREATE INDEX background_live ON crossclause.background_task (updated_at) WHERE sealed IS NOT NULL;
ALTER TABLE crossclause.background_task ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.background_task FORCE ROW LEVEL SECURITY;
CREATE POLICY background_own ON crossclause.background_task FOR ALL TO crossclause_app
  USING (
    organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
    AND actor_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
    AND crossclause.can_edit_project(organisation_id, project_id)
  );
GRANT SELECT ON crossclause.background_task TO crossclause_app;
GRANT INSERT (job_id, organisation_id, project_id, contract_id, conversation_id, revision, kind, steps,
  request_ids, max_pence, expires_at, sealed) ON crossclause.background_task TO crossclause_app;
GRANT UPDATE (done, state, reason, attention, notice_at, read_at, updated_at, sealed, ticket, claimed_at)
  ON crossclause.background_task TO crossclause_app;

-- A server without a user context may pick up one opaque envelope. Neither
-- account identifiers nor an approval in plaintext leave this function.
-- Only the scoped author can admit the step in the reservation transaction.
CREATE POLICY background_maintenance ON crossclause.background_task TO crossclause_migrator USING (true);
CREATE FUNCTION crossclause.claim_background_task()
RETURNS TABLE (payload bytea, lease uuid, position_index integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $claim$
BEGIN
  IF nullif(current_setting('crossclause.actor_id', true), '') IS NOT NULL
    OR nullif(current_setting('crossclause.organisation_id', true), '') IS NOT NULL THEN RETURN; END IF;

  -- No automatic retries once a step may have left the server. An abandoned
  -- pre-admission ticket, in contrast, can be fenced off and replaced.
  WITH abandoned AS (
    SELECT job_id FROM crossclause.background_task
    WHERE sealed IS NOT NULL AND (
      (state IN ('queued','paused') AND expires_at <= clock_timestamp())
      OR (state IN ('running','pausing','cancelling') AND claimed_at < clock_timestamp() - interval '3 minutes')
    ) FOR UPDATE SKIP LOCKED
  )
  UPDATE crossclause.background_task AS j SET state = 'stopped',
    reason = CASE WHEN state IN ('queued','paused') THEN 'expired' ELSE 'interrupted' END,
    updated_at = clock_timestamp(), notice_at = clock_timestamp(), read_at = NULL,
    ticket = NULL, claimed_at = NULL, sealed = NULL
  FROM abandoned WHERE abandoned.job_id = j.job_id;

  RETURN QUERY
    WITH pick AS (
      SELECT job_id FROM crossclause.background_task
      WHERE sealed IS NOT NULL AND state = 'queued' AND expires_at > clock_timestamp()
        AND (ticket IS NULL OR claimed_at < clock_timestamp() - interval '45 seconds')
      ORDER BY updated_at, job_id LIMIT 1 FOR UPDATE SKIP LOCKED
    )
    UPDATE crossclause.background_task AS j SET ticket = gen_random_uuid(), claimed_at = clock_timestamp()
    FROM pick WHERE j.job_id = pick.job_id
    RETURNING j.sealed, j.ticket, j.done;
END
$claim$;
REVOKE ALL ON FUNCTION crossclause.claim_background_task() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION crossclause.claim_background_task() TO crossclause_app;

-- Fail closed even when the author has lost access or the server secret
-- has changed. Only the claimant holds this ticket. No job data is returned.
CREATE FUNCTION crossclause.stop_background_ticket(token uuid)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $stop$
  UPDATE crossclause.background_task SET state = 'stopped', reason = 'interrupted',
    sealed = NULL, ticket = NULL, claimed_at = NULL, updated_at = clock_timestamp(),
    notice_at = clock_timestamp(), read_at = NULL
  WHERE ticket = token AND sealed IS NOT NULL
    AND nullif(current_setting('crossclause.actor_id', true), '') IS NULL
    AND nullif(current_setting('crossclause.organisation_id', true), '') IS NULL
$stop$;
REVOKE ALL ON FUNCTION crossclause.stop_background_ticket(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION crossclause.stop_background_ticket(uuid) TO crossclause_app;

\set project_purge_schema crossclause
\ir ../purge-project-data.sql
\unset project_purge_schema
