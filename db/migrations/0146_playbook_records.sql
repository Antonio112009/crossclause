-- SPDX-License-Identifier: AGPL-3.0-only
-- Keep a bounded pair of successful checks per author and agreement.
-- A private repair can await a decision independently of an assessment.
CREATE TABLE crossclause.playbook_record (
  organisation_id uuid NOT NULL,
  project_id uuid NOT NULL,
  contract_id uuid NOT NULL,
  actor_id uuid NOT NULL DEFAULT nullif(current_setting('crossclause.actor_id', true), '')::uuid,
  playbook_id uuid NOT NULL,
  playbook_version integer NOT NULL CHECK (playbook_version > 0),
  policy_version integer NOT NULL CHECK (policy_version > 0),
  client_id uuid,
  latest_revision integer CHECK (latest_revision > 0),
  latest bytea CHECK (octet_length(latest) BETWEEN 32 AND 262144),
  previous bytea CHECK (octet_length(previous) BETWEEN 32 AND 262144),
  pending bytea CHECK (octet_length(pending) BETWEEN 32 AND 1048576),
  CHECK ((latest_revision IS NULL) = (latest IS NULL)),
  CHECK (previous IS NULL OR latest IS NOT NULL),
  PRIMARY KEY (organisation_id, project_id, contract_id, actor_id, playbook_id),
  FOREIGN KEY (organisation_id, project_id, contract_id) REFERENCES crossclause.contract ON DELETE CASCADE,
  FOREIGN KEY (organisation_id, actor_id, playbook_id) REFERENCES crossclause.agent_playbook ON DELETE CASCADE
);

ALTER TABLE crossclause.playbook_record ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.playbook_record FORCE ROW LEVEL SECURITY;
CREATE POLICY record_author ON crossclause.playbook_record FOR ALL TO crossclause_app USING (
  organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
  AND actor_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
  AND crossclause.can_edit_project(organisation_id, project_id)
  AND (client_id IS NULL OR EXISTS (
    SELECT FROM crossclause.project_client pc
    WHERE (pc.organisation_id, pc.project_id, pc.client_id) =
          (playbook_record.organisation_id, playbook_record.project_id, playbook_record.client_id)
  ))
  AND EXISTS (
    SELECT FROM crossclause.project_ai_policy(playbook_record.organisation_id, playbook_record.project_id) p
    WHERE p.version = playbook_record.policy_version
      AND 'review' = ANY(p.purposes) AND p.fields @> ARRAY['question', 'document']
  )
);
CREATE POLICY record_maintenance ON crossclause.playbook_record TO crossclause_migrator USING (true);
GRANT SELECT ON crossclause.playbook_record TO crossclause_app;
GRANT INSERT (organisation_id, project_id, contract_id, playbook_id, playbook_version, policy_version,
  client_id, latest_revision, latest, pending) ON crossclause.playbook_record TO crossclause_app;
GRANT UPDATE (latest_revision, latest, previous, pending) ON crossclause.playbook_record TO crossclause_app;

-- Extend the two existing trigger functions so that monitor consent and
-- review records share the same withdrawal events and locking order.
CREATE OR REPLACE FUNCTION crossclause.watch_saved_revision()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $save$
BEGIN
  UPDATE crossclause.playbook_watch SET
    due_at = clock_timestamp() + interval '60 seconds', next_revision = NEW.head_revision
  WHERE (organisation_id, project_id, contract_id) = (NEW.organisation_id, NEW.project_id, NEW.contract_id)
    AND enabled AND remaining > 0;
  UPDATE crossclause.playbook_record SET pending = NULL
  WHERE (organisation_id, project_id, contract_id) = (NEW.organisation_id, NEW.project_id, NEW.contract_id)
    AND pending IS NOT NULL;
  RETURN NULL;
END
$save$;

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
  DELETE FROM crossclause.playbook_record
  WHERE organisation_id = org AND (project IS NULL OR project_id = project)
    AND (author IS NULL OR actor_id = author) AND (book IS NULL OR playbook_id = book)
    AND (customer IS NULL OR client_id = customer);
  RETURN NULL;
END
$withdraw$;

\set project_purge_schema crossclause
\ir ../purge-project-data.sql
\unset project_purge_schema
