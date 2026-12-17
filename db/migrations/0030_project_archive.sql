-- SPDX-License-Identifier: AGPL-3.0-only
ALTER TABLE crossclause.project ADD COLUMN archived_at timestamptz;
GRANT UPDATE (archived_at) ON crossclause.project TO crossclause_app;

CREATE FUNCTION crossclause.project_is_active(target_organisation uuid, target_project uuid)
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SET search_path = pg_catalog
AS $active$
  SELECT EXISTS (
    SELECT FROM crossclause.project AS project
    WHERE (project.organisation_id, project.project_id) = (target_organisation, target_project)
      AND project.archived_at IS NULL
  )
$active$;

CREATE FUNCTION crossclause.has_project_editor_grant(target_organisation uuid, target_project uuid)
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SET search_path = pg_catalog
AS $permission$
  SELECT EXISTS (
    SELECT FROM crossclause.project AS project
    JOIN crossclause.membership AS membership USING (organisation_id)
    WHERE (project.organisation_id, project.project_id) = (target_organisation, target_project)
      AND membership.account_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
      AND membership.permission_role IN ('owner', 'editor') AND membership.revoked_at IS NULL
  )
$permission$;

REVOKE ALL ON FUNCTION crossclause.project_is_active(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION crossclause.has_project_editor_grant(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION crossclause.project_is_active(uuid, uuid) TO crossclause_app;
GRANT EXECUTE ON FUNCTION crossclause.has_project_editor_grant(uuid, uuid) TO crossclause_app;

CREATE OR REPLACE FUNCTION crossclause.can_edit_project(project_organisation_id uuid, requested_project_id uuid)
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SET search_path = pg_catalog
AS $permission$
  SELECT crossclause.has_project_editor_grant(project_organisation_id, requested_project_id)
    AND crossclause.project_is_active(project_organisation_id, requested_project_id)
$permission$;

CREATE POLICY notes_need_active_project ON crossclause.clause_note AS RESTRICTIVE
  FOR INSERT TO crossclause_app WITH CHECK (crossclause.project_is_active(organisation_id, project_id));
CREATE POLICY note_activity_needs_active_project ON crossclause.clause_note_activity AS RESTRICTIVE
  FOR INSERT TO crossclause_app WITH CHECK (crossclause.project_is_active(organisation_id, project_id));
CREATE POLICY client_link_needs_active_project ON crossclause.project_client AS RESTRICTIVE
  FOR INSERT TO crossclause_app WITH CHECK (crossclause.project_is_active(organisation_id, project_id));

ALTER POLICY drafting_question_decision_read_editor ON crossclause.drafting_question_decision
  USING (crossclause.has_project_editor_grant(organisation_id, project_id));

ALTER POLICY word_export_event_editor_append ON crossclause.word_export_event
  WITH CHECK (
    organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
    AND actor_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
    AND crossclause.has_project_editor_grant(organisation_id, project_id)
    AND EXISTS (
      SELECT FROM crossclause.contract_snapshot AS snapshot
      WHERE (snapshot.organisation_id, snapshot.project_id, snapshot.contract_id, snapshot.snapshot_id, snapshot.revision)
        = (word_export_event.organisation_id, word_export_event.project_id, word_export_event.contract_id,
           word_export_event.snapshot_id, word_export_event.revision)
    )
  );
