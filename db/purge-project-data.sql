-- SPDX-License-Identifier: AGPL-3.0-only
-- Install in the application schema for the operator, or temporarily during recovery.
CREATE OR REPLACE FUNCTION :"project_purge_schema".purge_project_data(target_organisation uuid, target_project uuid, source_created_at timestamptz)
RETURNS boolean LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  -- Delete foreign-key dependants first. Some tables are absent from earlier archives.
  delete_order constant text[] := ARRAY[
    'clause_proposal_decision', 'clause_change_proposal', 'clause_note_activity', 'clause_note_reaction',
    'clause_rationale', 'clause_reply_receipt', 'semantic_link', 'contract_clause_link', 'contract_clause_search',
    'contract_edit_receipt', 'contract_experience_check', 'contract_favourite', 'contract_legal_bookmark',
    'contract_tag', 'contract_test_run', 'contract_test_run_slot', 'contract_test',
    'background_task', 'agent_schedule', 'playbook_watch', 'playbook_queue', 'playbook_automation',
    'playbook_record', 'review_continuation',
    'document_conversation_turn', 'negotiation_round',
    'dispute_simulation', 'document_export_event', 'word_export_event', 'drafting_question_decision',
    'integrity_assignment_receipt', 'integrity_finding_assignment', 'integrity_finding_decision', 'integrity_run_receipt',
    'project_access_event', 'project_client', 'project_client_link_event', 'project_grant', 'project_invitation',
    'project_preservation_hold_event', 'project_retention_event', 'project_template_availability_event',
    'snapshot_display_label', 'snapshot_review_receipt', 'snapshot_review_return', 'snapshot_schedule_link',
    'snapshot_signing_declaration', 'clause_note', 'document_conversation', 'integrity_run',
    'snapshot_review_request', 'contract_snapshot', 'contract_revision', 'contract', 'project_folder',
    'project_template'
  ];
  retained constant text[] := ARRAY[
    'ai_budget_reservation',
    'discussion_backup_expiry_report', 'discussion_deletion_outcome', 'discussion_deletion_request',
    'integrity_backup_expiry_report', 'integrity_deletion_outcome', 'integrity_deletion_request',
    'project_deletion_request', 'project_deletion_operation', 'project_backup_expiry_report'
  ];
  target_table text;
BEGIN
  PERFORM FROM crossclause.project
  WHERE (organisation_id, project_id, created_at) = (target_organisation, target_project, source_created_at)
  FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;

  IF EXISTS (
    SELECT FROM pg_class AS relation
    WHERE relation.relnamespace = 'crossclause'::regnamespace AND relation.relkind IN ('r', 'p', 'm', 'f')
      AND (relation.relkind IN ('m', 'f')
        OR (relation.relname <> 'project' AND relation.relname <> ALL (delete_order || retained)))
      AND 2 = (SELECT count(*) FROM pg_attribute
        WHERE attrelid = relation.oid AND attname IN ('organisation_id', 'project_id') AND NOT attisdropped)
  ) THEN
    RAISE EXCEPTION 'A project table has no retention rule';
  END IF;

  -- A test on another project can quote a provision from this one. Drop
  -- the corresponding slot and its result, leaving unrelated runs intact.
  IF to_regclass('crossclause.contract_test_run') IS NOT NULL THEN
    DELETE FROM crossclause.contract_test_run_slot s USING crossclause.contract_test_run r
    WHERE (s.organisation_id, s.project_id, s.contract_id, s.actor_id, s.test_id, s.run_id)
      = (r.organisation_id, r.project_id, r.contract_id, r.actor_id, r.test_id, r.run_id)
      AND r.organisation_id = target_organisation AND r.project_id <> target_project
      AND EXISTS (SELECT FROM jsonb_array_elements(r.before_pins || r.after_pins) AS pin
        WHERE (pin->>'projectId')::uuid = target_project);
  END IF;

  -- The contract head points back to its revision until the contract row is deleted.
  IF EXISTS (SELECT FROM pg_constraint WHERE conname = 'contract_head_exists'
    AND connamespace = 'crossclause'::regnamespace AND condeferrable) THEN
    SET CONSTRAINTS crossclause.contract_head_exists DEFERRED;
  END IF;
  FOREACH target_table IN ARRAY delete_order LOOP
    IF EXISTS (SELECT FROM pg_class
      WHERE oid = to_regclass(format('crossclause.%I', target_table)) AND relkind IN ('r', 'p')) THEN
      EXECUTE format('DELETE FROM crossclause.%I WHERE organisation_id = $1 AND project_id = $2', target_table)
        USING target_organisation, target_project;
    END IF;
  END LOOP;
  DELETE FROM crossclause.project
  WHERE (organisation_id, project_id, created_at) = (target_organisation, target_project, source_created_at);
  IF NOT FOUND THEN RAISE EXCEPTION 'The locked project could not be removed'; END IF;
  RETURN true;
END
$$;

REVOKE ALL ON FUNCTION :"project_purge_schema".purge_project_data(uuid, uuid, timestamptz) FROM PUBLIC;
