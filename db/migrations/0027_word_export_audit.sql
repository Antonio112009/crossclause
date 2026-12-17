-- SPDX-License-Identifier: AGPL-3.0-only
CREATE TABLE crossclause.word_export_event (
  event_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  organisation_id uuid NOT NULL,
  project_id uuid NOT NULL,
  contract_id uuid NOT NULL,
  snapshot_id uuid NOT NULL,
  revision integer NOT NULL CHECK (revision > 0),
  actor_id uuid NOT NULL DEFAULT nullif(current_setting('crossclause.actor_id', true), '')::uuid,
  actor_name text NOT NULL CHECK (char_length(btrim(actor_name)) BETWEEN 1 AND 160),
  request_id uuid NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX word_export_event_timeline
  ON crossclause.word_export_event (organisation_id, project_id, event_id DESC);
ALTER TABLE crossclause.word_export_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.word_export_event FORCE ROW LEVEL SECURITY;

CREATE POLICY word_export_event_owner_read ON crossclause.word_export_event FOR SELECT TO crossclause_app
  USING (EXISTS (
    SELECT FROM crossclause.membership AS owner
    WHERE owner.organisation_id = word_export_event.organisation_id
      AND owner.account_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
      AND owner.permission_role = 'owner' AND owner.revoked_at IS NULL
  ));

CREATE POLICY word_export_event_editor_append ON crossclause.word_export_event FOR INSERT TO crossclause_app
  WITH CHECK (
    organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
    AND actor_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
    AND crossclause.can_edit_project(organisation_id, project_id)
    AND EXISTS (
      SELECT FROM crossclause.contract_snapshot AS snapshot
      WHERE (snapshot.organisation_id, snapshot.project_id, snapshot.contract_id, snapshot.snapshot_id, snapshot.revision)
        = (word_export_event.organisation_id, word_export_event.project_id, word_export_event.contract_id,
           word_export_event.snapshot_id, word_export_event.revision)
    )
  );

CREATE FUNCTION crossclause.capture_word_export_actor()
  RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = pg_catalog
AS $actor$
BEGIN
  SELECT display_name INTO NEW.actor_name
  FROM crossclause.account WHERE account_id = NEW.actor_id;
  RETURN NEW;
END
$actor$;

REVOKE ALL ON FUNCTION crossclause.capture_word_export_actor() FROM PUBLIC;
CREATE TRIGGER word_export_capture_actor
  BEFORE INSERT ON crossclause.word_export_event
  FOR EACH ROW EXECUTE FUNCTION crossclause.capture_word_export_actor();

GRANT SELECT ON crossclause.word_export_event TO crossclause_app;
GRANT INSERT (organisation_id, project_id, contract_id, snapshot_id, revision, request_id)
  ON crossclause.word_export_event TO crossclause_app;
