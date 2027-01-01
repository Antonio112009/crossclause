// SPDX-License-Identifier: AGPL-3.0-only
import { getAuthRuntime } from "@/server/auth"
import { reportFailure } from "@/server/diagnostics"

export const dynamic = "force-dynamic"

export async function GET() {
  const headers = { "cache-control": "no-store" }
  try {
    const { authPool, applicationPool } = getAuthRuntime()
    await Promise.all([
      authPool.query('SELECT "factorVerified" FROM crossclause_auth.session LIMIT 0'),
      applicationPool.query("SELECT FROM crossclause.visible_organisations(false) LIMIT 0"),
      applicationPool.query("SELECT two_factor_required, two_factor_version FROM crossclause.organisation LIMIT 0"),
      applicationPool.query("SELECT FROM crossclause.list_organisation_members(NULL) LIMIT 0"),
      applicationPool.query("SELECT FROM crossclause.organisation_member_revocation LIMIT 0"),
      applicationPool.query("SELECT FROM crossclause.organisation_member_restoration LIMIT 0"),
      applicationPool.query("SELECT name_version FROM crossclause.organisation_client LIMIT 0"),
      applicationPool.query("SELECT FROM crossclause.organisation_client_name_change LIMIT 0"),
      applicationPool.query("SELECT FROM crossclause.client_name_copy LIMIT 0"),
      applicationPool.query("SELECT FROM crossclause.document_conversation LIMIT 0"),
      applicationPool.query("SELECT job_id, state, notice_at, read_at, schedule_id FROM crossclause.background_task LIMIT 0"),
      applicationPool.query("SELECT schedule_id, version, pending_id FROM crossclause.agent_schedule LIMIT 0"),
      applicationPool.query("SELECT playbook_id, version, sealed FROM crossclause.agent_playbook LIMIT 0"),
      applicationPool.query("SELECT playbook_id, version, due_at, ticket FROM crossclause.playbook_watch LIMIT 0"),
      applicationPool.query("SELECT latest, previous, pending, risk_event_id, risk_at, risk_read_at, risk_count FROM crossclause.playbook_record LIMIT 0"),
      applicationPool.query("SELECT playbook_id, version, remaining, spent_pence, ticket FROM crossclause.playbook_automation LIMIT 0"),
      applicationPool.query("SELECT playbook_id, contract_id, revision, due_at FROM crossclause.playbook_queue LIMIT 0"),
      applicationPool.query("SELECT FROM crossclause.document_conversation_turn LIMIT 0"),
      applicationPool.query("SELECT FROM crossclause.project LIMIT 0"),
      applicationPool.query("SELECT FROM crossclause.project_client_link_event LIMIT 0"),
      applicationPool.query("SELECT FROM crossclause.project_preservation_hold_event LIMIT 0"),
      applicationPool.query("SELECT FROM crossclause.project_retention_event LIMIT 0"),
      applicationPool.query("SELECT FROM crossclause.project_deletion_review LIMIT 0"),
      applicationPool.query("SELECT FROM crossclause.project_deletion_request LIMIT 0"),
      applicationPool.query("SELECT FROM crossclause.project_deletion_operation LIMIT 0"),
      applicationPool.query("SELECT FROM crossclause.project_backup_expiry_report LIMIT 0"),
      applicationPool.query("SELECT FROM crossclause.integrity_deletion_candidate LIMIT 0"),
      applicationPool.query("SELECT FROM crossclause.integrity_deletion_request LIMIT 0"),
      applicationPool.query("SELECT FROM crossclause.discussion_deletion_candidate LIMIT 0"),
      applicationPool.query("SELECT FROM crossclause.discussion_deletion_request LIMIT 0"),
      applicationPool.query("SELECT FROM crossclause.discussion_deletion_outcome LIMIT 0"),
      applicationPool.query("SELECT FROM crossclause.discussion_backup_expiry_report LIMIT 0"),
      applicationPool.query("SELECT FROM crossclause.integrity_deletion_outcome LIMIT 0"),
      applicationPool.query("SELECT FROM crossclause.integrity_backup_expiry_report LIMIT 0"),
      applicationPool.query(`
        SELECT starter_template_id, starter_template_version, project_template_id, project_template_version, required_outline
        FROM crossclause.contract LIMIT 0
      `),
      applicationPool.query("SELECT governing_law_code, governing_law_custom_name, letterhead, intended_execution_date, assessment_date, drafting_brief, editor_session_id, editor_clause_id, company_profile_version, copy_review_variables FROM crossclause.contract_revision LIMIT 0"),
      applicationPool.query("SELECT FROM crossclause.snapshot_schedule_link LIMIT 0"),
      applicationPool.query("SELECT FROM crossclause.contract_clause_link LIMIT 0"),
      applicationPool.query("SELECT changed FROM crossclause.current_semantic_link LIMIT 0"),
      applicationPool.query("SELECT FROM crossclause.snapshot_display_label LIMIT 0"),
      applicationPool.query("SELECT FROM crossclause.drafting_question_decision LIMIT 0"),
      applicationPool.query("SELECT FROM crossclause.integrity_finding_decision LIMIT 0"),
      applicationPool.query("SELECT FROM crossclause.integrity_finding_assignment LIMIT 0"),
      applicationPool.query("SELECT FROM crossclause.integrity_assignment_notification LIMIT 0"),
      applicationPool.query("SELECT FROM crossclause.integrity_assignment_receipt LIMIT 0"),
      applicationPool.query("SELECT decision_question, decision_id FROM crossclause.clause_rationale LIMIT 0"),
      applicationPool.query("SELECT FROM crossclause.clause_change_proposal LIMIT 0"),
      applicationPool.query("SELECT proposal_batch FROM crossclause.contract_revision LIMIT 0"),
      applicationPool.query("SELECT successor_id FROM crossclause.clause_proposal_decision LIMIT 0"),
      applicationPool.query("SELECT status, result, retry_of, schedule_links, parameters_version FROM crossclause.integrity_run LIMIT 0"),
      applicationPool.query("SELECT event_type, action_count FROM crossclause.integrity_run_notification LIMIT 0"),
      applicationPool.query("SELECT format, snapshot_id FROM crossclause.document_export_event LIMIT 0"),
      applicationPool.query("SELECT required_fields, publication_request_id, published_at, heading_depths, required_sections, drafting_defaults, clause_texts FROM crossclause.project_template LIMIT 0"),
      applicationPool.query("SELECT withdrawn FROM crossclause.project_template_availability LIMIT 0"),
      applicationPool.query("SELECT payment_terms, vat_number FROM crossclause.company_profile_version LIMIT 0"),
      applicationPool.query("SELECT cover_page, footer, watermark, logo_sha256, show_contents, body_font_half_points, running_header, logo_alignment, list_indent_points, footnote_font_half_points FROM crossclause.letterhead_version LIMIT 0"),
      applicationPool.query("SELECT png, width, height FROM crossclause.letterhead_logo LIMIT 0"),
      applicationPool.query("SELECT FROM crossclause.clause_note_reaction LIMIT 0"),
      applicationPool.query("SELECT selection_start, selection_end, selection_quote FROM crossclause.clause_note LIMIT 0"),
      applicationPool.query("SELECT title_fts, body_fts FROM crossclause.contract_clause_search LIMIT 0"),
      applicationPool.query("SELECT event_type FROM crossclause.clause_reply_notification LIMIT 0"),
      applicationPool.query("SELECT event_type, latest_revision FROM crossclause.contract_edit_notification LIMIT 0"),
      applicationPool.query("SELECT read_through_revision FROM crossclause.contract_edit_receipt LIMIT 0"),
      applicationPool.query("SELECT FROM crossclause.snapshot_review_request LIMIT 0"),
      applicationPool.query("SELECT event_type FROM crossclause.snapshot_review_notification LIMIT 0"),
      applicationPool.query("SELECT outcome, rules_version FROM crossclause.snapshot_review_return LIMIT 0"),
    ])
    return new Response(null, { status: 204, headers })
  } catch (error) {
    reportFailure("readiness", error)
    return new Response(null, { status: 503, headers })
  }
}
