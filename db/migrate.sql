-- SPDX-License-Identifier: AGPL-3.0-only
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path = pg_catalog;
DO $migration$
BEGIN
  IF current_user <> 'crossclause_migrator' THEN
    RAISE EXCEPTION 'Connect as crossclause_migrator to apply migrations';
  END IF;
END
$migration$;

SELECT pg_advisory_xact_lock(2083811305);

CREATE SCHEMA IF NOT EXISTS crossclause;
REVOKE ALL ON SCHEMA crossclause FROM PUBLIC;

CREATE TABLE IF NOT EXISTS crossclause.schema_migration (
  version integer PRIMARY KEY CHECK (version > 0),
  applied_at timestamptz NOT NULL DEFAULT now()
);

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 1
) AS apply_identity_foundation \gset

\if :apply_identity_foundation
  \ir migrations/0001_identity.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (1);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 2
) AS apply_closed_auth \gset

\if :apply_closed_auth
  \ir migrations/0002_closed_auth.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (2);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 3
) AS apply_organisation_directory \gset

\if :apply_organisation_directory
  \ir migrations/0003_organisation_directory.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (3);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 4
) AS apply_projects \gset

\if :apply_projects
  \ir migrations/0004_projects.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (4);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 5
) AS apply_session_factor \gset

\if :apply_session_factor
  \ir migrations/0005_session_factor.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (5);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 6
) AS apply_contract_drafts \gset

\if :apply_contract_drafts
  \ir migrations/0006_contract_drafts.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (6);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 7
) AS apply_create_organisation \gset

\if :apply_create_organisation
  \ir migrations/0007_create_organisation.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (7);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 8
) AS apply_project_invitations \gset

\if :apply_project_invitations
  \ir migrations/0008_project_invitations.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (8);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 9
) AS apply_project_access_management \gset

\if :apply_project_access_management
  \ir migrations/0009_project_access_management.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (9);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 10
) AS apply_named_contract_snapshots \gset

\if :apply_named_contract_snapshots
  \ir migrations/0010_named_contract_snapshots.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (10);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 11
) AS apply_project_settings \gset

\if :apply_project_settings
  \ir migrations/0011_project_settings.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (11);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 12
) AS apply_clause_notes \gset

\if :apply_clause_notes
  \ir migrations/0012_clause_notes.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (12);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 13
) AS apply_clause_note_activity \gset

\if :apply_clause_note_activity
  \ir migrations/0013_clause_note_activity.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (13);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 14
) AS apply_project_access_audit \gset

\if :apply_project_access_audit
  \ir migrations/0014_project_access_audit.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (14);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 15
) AS apply_snapshot_signing_declaration \gset

\if :apply_snapshot_signing_declaration
  \ir migrations/0015_snapshot_signing_declaration.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (15);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 16
) AS apply_starter_template_provenance \gset

\if :apply_starter_template_provenance
  \ir migrations/0016_starter_template_provenance.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (16);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 17
) AS apply_revision_governing_law \gset

\if :apply_revision_governing_law
  \ir migrations/0017_revision_governing_law.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (17);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 18
) AS apply_drafting_question_decisions \gset

\if :apply_drafting_question_decisions
  \ir migrations/0018_drafting_question_decisions.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (18);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 19
) AS apply_historical_undo \gset

\if :apply_historical_undo
  \ir migrations/0019_historical_undo.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (19);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 20
) AS apply_organisation_clients \gset

\if :apply_organisation_clients
  \ir migrations/0020_organisation_clients.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (20);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 21
) AS apply_project_folders \gset

\if :apply_project_folders
  \ir migrations/0021_project_folders.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (21);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 22
) AS apply_contract_folder_placement \gset

\if :apply_contract_folder_placement
  \ir migrations/0022_contract_folder_placement.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (22);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 23
) AS apply_personal_contract_favourites \gset

\if :apply_personal_contract_favourites
  \ir migrations/0023_personal_contract_favourites.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (23);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 24
) AS apply_organisation_isolation \gset

\if :apply_organisation_isolation
  \ir migrations/0024_organisation_isolation.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (24);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 25
) AS apply_revision_author_names \gset

\if :apply_revision_author_names
  \ir migrations/0025_revision_author_names.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (25);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 26
) AS apply_project_contract_pins \gset

\if :apply_project_contract_pins
  \ir migrations/0026_project_contract_pins.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (26);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 27
) AS apply_word_export_audit \gset

\if :apply_word_export_audit
  \ir migrations/0027_word_export_audit.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (27);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 28
) AS apply_organisation_company_profile \gset

\if :apply_organisation_company_profile
  \ir migrations/0028_organisation_company_profile.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (28);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 29
) AS apply_contract_tags \gset

\if :apply_contract_tags
  \ir migrations/0029_contract_tags.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (29);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 30
) AS apply_project_archive \gset

\if :apply_project_archive
  \ir migrations/0030_project_archive.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (30);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 31
) AS apply_clause_reply_notifications \gset

\if :apply_clause_reply_notifications
  \ir migrations/0031_clause_reply_notifications.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (31);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 32
) AS apply_snapshot_review_request \gset

\if :apply_snapshot_review_request
  \ir migrations/0032_snapshot_review_request.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (32);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 33
) AS apply_snapshot_review_return \gset

\if :apply_snapshot_review_return
  \ir migrations/0033_snapshot_review_return.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (33);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 34
) AS apply_project_templates \gset

\if :apply_project_templates
  \ir migrations/0034_project_templates.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (34);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 35
) AS apply_integrity_finding_decisions \gset

\if :apply_integrity_finding_decisions
  \ir migrations/0035_integrity_finding_decisions.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (35);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 36
) AS apply_snapshot_review_approval \gset

\if :apply_snapshot_review_approval
  \ir migrations/0036_snapshot_review_approval.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (36);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 37
) AS apply_organisation_letterheads \gset

\if :apply_organisation_letterheads
  \ir migrations/0037_organisation_letterheads.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (37);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 38
) AS apply_contract_revision_letterhead \gset

\if :apply_contract_revision_letterhead
  \ir migrations/0038_contract_revision_letterhead.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (38);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 39
) AS apply_clause_note_reaction \gset

\if :apply_clause_note_reaction
  \ir migrations/0039_clause_note_reaction.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (39);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 40
) AS apply_current_clause_index \gset

\if :apply_current_clause_index
  \ir migrations/0040_index_current_clauses.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (40);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 41
) AS apply_discussion_mentions \gset

\if :apply_discussion_mentions
  \ir migrations/0041_discussion_mentions.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (41);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 42
) AS apply_clause_note_selection \gset

\if :apply_clause_note_selection
  \ir migrations/0042_clause_note_selection.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (42);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 43
) AS apply_snapshot_approval_exceptions \gset

\if :apply_snapshot_approval_exceptions
  \ir migrations/0043_snapshot_approval_exceptions.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (43);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 44
) AS apply_clause_note_assignment \gset

\if :apply_clause_note_assignment
  \ir migrations/0044_clause_note_assignment.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (44);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 45
) AS apply_integrity_runs \gset

\if :apply_integrity_runs
  \ir migrations/0045_integrity_runs.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (45);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 46
) AS apply_integrity_run_retries \gset

\if :apply_integrity_run_retries
  \ir migrations/0046_integrity_run_retries.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (46);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 47
) AS apply_integrity_run_notifications \gset

\if :apply_integrity_run_notifications
  \ir migrations/0047_integrity_run_notifications.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (47);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 48
) AS apply_letterhead_cover_page \gset

\if :apply_letterhead_cover_page
  \ir migrations/0048_letterhead_cover_page.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (48);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 49
) AS apply_contract_review_dates \gset

\if :apply_contract_review_dates
  \ir migrations/0049_contract_review_dates.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (49);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 50
) AS apply_company_profile_payment_terms \gset

\if :apply_company_profile_payment_terms
  \ir migrations/0050_company_profile_payment_terms.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (50);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 51
) AS apply_contract_drafting_brief \gset

\if :apply_contract_drafting_brief
  \ir migrations/0051_contract_drafting_brief.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (51);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 52
) AS apply_snapshot_schedule_links \gset

\if :apply_snapshot_schedule_links
  \ir migrations/0052_snapshot_schedule_links.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (52);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 53
) AS apply_organisation_members_directory \gset

\if :apply_organisation_members_directory
  \ir migrations/0053_organisation_members_directory.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (53);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 54
) AS apply_snapshot_review_notifications \gset

\if :apply_snapshot_review_notifications
  \ir migrations/0054_snapshot_review_notifications.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (54);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 55
) AS apply_letterhead_footer \gset

\if :apply_letterhead_footer
  \ir migrations/0055_letterhead_footer.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (55);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 56
) AS apply_project_preservation_holds \gset

\if :apply_project_preservation_holds
  \ir migrations/0056_project_preservation_holds.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (56);
\endif


SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 57
) AS apply_organisation_two_factor_policy \gset

\if :apply_organisation_two_factor_policy
  \ir migrations/0057_organisation_two_factor_policy.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (57);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 58
) AS apply_snapshot_display_labels \gset

\if :apply_snapshot_display_labels
  \ir migrations/0058_snapshot_display_labels.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (58);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 59
) AS apply_letterhead_watermark \gset

\if :apply_letterhead_watermark
  \ir migrations/0059_letterhead_watermark.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (59);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 60
) AS apply_letterhead_logos \gset

\if :apply_letterhead_logos
  \ir migrations/0060_letterhead_logos.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (60);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 61
) AS apply_letterhead_contents \gset

\if :apply_letterhead_contents
  \ir migrations/0061_letterhead_contents.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (61);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 62
) AS apply_contract_edit_notifications \gset

\if :apply_contract_edit_notifications
  \ir migrations/0062_contract_edit_notifications.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (62);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 63
) AS apply_integrity_action_notifications \gset

\if :apply_integrity_action_notifications
  \ir migrations/0063_integrity_action_notifications.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (63);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 64
) AS apply_project_template_availability \gset

\if :apply_project_template_availability
  \ir migrations/0064_project_template_availability.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (64);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 65
) AS apply_letterhead_body_font_size \gset

\if :apply_letterhead_body_font_size
  \ir migrations/0065_letterhead_body_font_size.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (65);
\endif


SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 66
) AS apply_document_export_formats \gset

\if :apply_document_export_formats
  \ir migrations/0066_document_export_formats.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (66);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 67
) AS apply_project_template_inputs \gset

\if :apply_project_template_inputs
  \ir migrations/0067_project_template_inputs.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (67);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 68
) AS apply_letterhead_running_header \gset

\if :apply_letterhead_running_header
  \ir migrations/0068_letterhead_running_header.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (68);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 69
) AS apply_working_pdf_preparations \gset

\if :apply_working_pdf_preparations
  \ir migrations/0069_working_pdf_preparations.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (69);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 70
) AS apply_organisation_member_revocations \gset

\if :apply_organisation_member_revocations
  \ir migrations/0070_organisation_member_revocations.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (70);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 71
) AS apply_private_document_conversations \gset

\if :apply_private_document_conversations
  \ir migrations/0071_private_document_conversations.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (71);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 72
) AS apply_organisation_client_name_history \gset

\if :apply_organisation_client_name_history
  \ir migrations/0072_organisation_client_name_history.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (72);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 73
) AS apply_company_profile_vat \gset

\if :apply_company_profile_vat
  \ir migrations/0073_company_profile_vat.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (73);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 74
) AS apply_project_template_publication \gset

\if :apply_project_template_publication
  \ir migrations/0074_project_template_publication.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (74);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 75
) AS apply_integrity_run_schedule_inputs \gset

\if :apply_integrity_run_schedule_inputs
  \ir migrations/0075_integrity_run_schedule_inputs.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (75);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 76
) AS apply_organisation_member_restorations \gset

\if :apply_organisation_member_restorations
  \ir migrations/0076_organisation_member_restorations.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (76);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 77
) AS apply_project_template_publication_dates \gset

\if :apply_project_template_publication_dates
  \ir migrations/0077_project_template_publication_dates.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (77);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 78
) AS apply_contract_editor_sessions \gset

\if :apply_contract_editor_sessions
  \ir migrations/0078_contract_editor_sessions.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (78);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 79
) AS apply_integrity_finding_assignments \gset

\if :apply_integrity_finding_assignments
  \ir migrations/0079_integrity_finding_assignments.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (79);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 80
) AS apply_contract_company_profile_version \gset

\if :apply_contract_company_profile_version
  \ir migrations/0080_contract_company_profile_version.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (80);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 81
) AS apply_project_client_link_history \gset

\if :apply_project_client_link_history
  \ir migrations/0081_project_client_link_history.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (81);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 82
) AS apply_letterhead_logo_alignment \gset

\if :apply_letterhead_logo_alignment
  \ir migrations/0082_letterhead_logo_alignment.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (82);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 83
) AS apply_project_retention_periods \gset

\if :apply_project_retention_periods
  \ir migrations/0083_project_retention_periods.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (83);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 84
) AS apply_integrity_report_exports \gset

\if :apply_integrity_report_exports
  \ir migrations/0084_integrity_report_exports.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (84);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 85
) AS apply_copy_review_variables \gset

\if :apply_copy_review_variables
  \ir migrations/0085_copy_review_variables.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (85);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 86
) AS apply_project_template_heading_depths \gset

\if :apply_project_template_heading_depths
  \ir migrations/0086_project_template_heading_depths.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (86);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 87
) AS apply_letterhead_list_and_footnote_styles \gset

\if :apply_letterhead_list_and_footnote_styles
  \ir migrations/0087_letterhead_list_and_footnote_styles.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (87);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 88
) AS apply_project_required_sections \gset

\if :apply_project_required_sections
  \ir migrations/0088_project_required_sections.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (88);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 89
) AS apply_project_template_drafting_defaults \gset

\if :apply_project_template_drafting_defaults
  \ir migrations/0089_project_template_drafting_defaults.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (89);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 90
) AS apply_integrity_failed_schedule_retries \gset

\if :apply_integrity_failed_schedule_retries
  \ir migrations/0090_integrity_failed_schedule_retries.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (90);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 91
) AS apply_organisation_member_role_changes \gset

\if :apply_organisation_member_role_changes
  \ir migrations/0091_organisation_member_role_changes.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (91);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 92
) AS apply_integrity_parameter_versions \gset

\if :apply_integrity_parameter_versions
  \ir migrations/0092_integrity_parameter_versions.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (92);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 93
) AS apply_client_name_copies \gset

\if :apply_client_name_copies
  \ir migrations/0093_client_name_copies.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (93);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 94
) AS apply_integrity_deletion_requests \gset

\if :apply_integrity_deletion_requests
  \ir migrations/0094_integrity_deletion_requests.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (94);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 95
) AS apply_integrity_deletion_outcomes \gset

\if :apply_integrity_deletion_outcomes
  \ir migrations/0095_integrity_deletion_outcomes.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (95);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 96
) AS apply_integrity_backup_expiry_reports \gset

\if :apply_integrity_backup_expiry_reports
  \ir migrations/0096_integrity_backup_expiry_reports.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (96);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 97
) AS apply_discussion_deletion_requests \gset

\if :apply_discussion_deletion_requests
  \ir migrations/0097_discussion_deletion_requests.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (97);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 98
) AS apply_discussion_deletion_outcomes \gset

\if :apply_discussion_deletion_outcomes
  \ir migrations/0098_discussion_deletion_outcomes.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (98);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 99
) AS apply_complete_discussion_deletions \gset

\if :apply_complete_discussion_deletions
  \ir migrations/0099_complete_discussion_deletions.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (99);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 100
) AS apply_discussion_backup_expiry_reports \gset

\if :apply_discussion_backup_expiry_reports
  \ir migrations/0100_discussion_backup_expiry_reports.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (100);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 101
) AS apply_project_deletion_requests \gset

\if :apply_project_deletion_requests
  \ir migrations/0101_project_deletion_requests.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (101);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 102
) AS apply_execute_project_deletions \gset

\if :apply_execute_project_deletions
  \ir migrations/0102_execute_project_deletions.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (102);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 103
) AS apply_project_template_wording \gset

\if :apply_project_template_wording
  \ir migrations/0103_project_template_wording.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (103);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 104
) AS apply_project_backup_expiry_reports \gset

\if :apply_project_backup_expiry_reports
  \ir migrations/0104_project_backup_expiry_reports.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (104);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 105
) AS apply_finding_assignment_notifications \gset

\if :apply_finding_assignment_notifications
  \ir migrations/0105_finding_assignment_notifications.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (105);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 106
) AS apply_clause_rationale \gset

\if :apply_clause_rationale
  \ir migrations/0106_clause_rationale.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (106);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 107
) AS apply_rationale_report_exports \gset

\if :apply_rationale_report_exports
  \ir migrations/0107_rationale_report_exports.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (107);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 108
) AS apply_clause_change_proposals \gset

\if :apply_clause_change_proposals
  \ir migrations/0108_clause_change_proposals.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (108);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 109
) AS apply_clause_proposal_decisions \gset

\if :apply_clause_proposal_decisions
  \ir migrations/0109_clause_proposal_decisions.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (109);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 110
) AS apply_clause_proposal_dispositions \gset

\if :apply_clause_proposal_dispositions
  \ir migrations/0110_clause_proposal_dispositions.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (110);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 111
) AS apply_contract_proposal_batch_origin \gset

\if :apply_contract_proposal_batch_origin
  \ir migrations/0111_contract_proposal_batch_origin.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (111);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 112
) AS apply_rationale_drafting_answers \gset

\if :apply_rationale_drafting_answers
  \ir migrations/0112_rationale_drafting_answers.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (112);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 114
) AS apply_organisation_ownership_transfers \gset

\if :apply_organisation_ownership_transfers
  \ir migrations/0114_organisation_ownership_transfers.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (114);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 115
) AS apply_company_bank_details \gset

\if :apply_company_bank_details
  \ir migrations/0115_company_bank_details.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (115);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 116
) AS apply_company_bank_details_insertion \gset

\if :apply_company_bank_details_insertion
  \ir migrations/0116_company_bank_details_insertion.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (116);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 117
) AS apply_contract_clause_links \gset

\if :apply_contract_clause_links
  \ir migrations/0117_contract_clause_links.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (117);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 118
) AS apply_review_receipt_visibility \gset

\if :apply_review_receipt_visibility
  \ir migrations/0118_review_receipt_visibility.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (118);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 119
) AS apply_ai_policy \gset

\if :apply_ai_policy
  \ir migrations/0119_ai_policy.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (119);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 120
) AS apply_model_accounting \gset

\if :apply_model_accounting
  \ir migrations/0120_model_accounting.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (120);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 121
) AS apply_model_conversations \gset

\if :apply_model_conversations
  \ir migrations/0121_model_conversations.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (121);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 122
) AS apply_private_agent_edits \gset

\if :apply_private_agent_edits
  \ir migrations/0122_private_agent_edits.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (122);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 123
) AS apply_private_legal_bookmarks \gset

\if :apply_private_legal_bookmarks
  \ir migrations/0123_private_legal_bookmarks.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (123);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 124
) AS apply_private_legal_research \gset

\if :apply_private_legal_research
  \ir migrations/0124_private_legal_research.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (124);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 125
) AS apply_private_contract_review \gset

\if :apply_private_contract_review
  \ir migrations/0125_private_contract_review.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (125);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 126
) AS apply_private_dispute_simulations \gset

\if :apply_private_dispute_simulations
  \ir migrations/0126_private_dispute_simulations.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (126);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 127
) AS apply_company_experience \gset

\if :apply_company_experience
  \ir migrations/0127_company_experience.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (127);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 128
) AS apply_custom_experience \gset

\if :apply_custom_experience
  \ir migrations/0128_custom_experience.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (128);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 129
) AS apply_negotiation_ledger \gset

\if :apply_negotiation_ledger
  \ir migrations/0129_negotiation_ledger.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (129);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 130
) AS apply_deal_evidence \gset

\if :apply_deal_evidence
  \ir migrations/0130_deal_evidence.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (130);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 131
) AS apply_private_contract_tests \gset

\if :apply_private_contract_tests
  \ir migrations/0131_private_contract_tests.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (131);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 132
) AS apply_party_memory \gset

\if :apply_party_memory
  \ir migrations/0132_party_memory.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (132);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 133
) AS apply_contract_test_history \gset

\if :apply_contract_test_history
  \ir migrations/0133_contract_test_history.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (133);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 134
) AS apply_memory_versions \gset

\if :apply_memory_versions
  \ir migrations/0134_memory_versions.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (134);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 135
) AS apply_memory_conflicts \gset

\if :apply_memory_conflicts
  \ir migrations/0135_memory_conflicts.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (135);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 136
) AS apply_semantic_links \gset

\if :apply_semantic_links
  \ir migrations/0136_semantic_links.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (136);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 137
) AS apply_semantic_test_pins \gset

\if :apply_semantic_test_pins
  \ir migrations/0137_semantic_test_pins.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (137);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 138
) AS apply_chat_review_plans \gset

\if :apply_chat_review_plans
  \ir migrations/0138_chat_review_plans.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (138);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 139
) AS apply_specialist_review_steps \gset

\if :apply_specialist_review_steps
  \ir migrations/0139_specialist_review_steps.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (139);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 140
) AS apply_review_continuations \gset

\if :apply_review_continuations
  \ir migrations/0140_review_continuations.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (140);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 141
) AS apply_private_task_costs \gset

\if :apply_private_task_costs
  \ir migrations/0141_private_task_costs.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (141);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 142
) AS apply_background_tasks \gset

\if :apply_background_tasks
  \ir migrations/0142_background_tasks.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (142);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 143
) AS apply_agent_schedules \gset

\if :apply_agent_schedules
  \ir migrations/0143_agent_schedules.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (143);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 144
) AS apply_agent_playbooks \gset

\if :apply_agent_playbooks
  \ir migrations/0144_agent_playbooks.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (144);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 145
) AS apply_playbook_watch \gset

\if :apply_playbook_watch
  \ir migrations/0145_playbook_watch.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (145);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 146
) AS apply_playbook_records \gset

\if :apply_playbook_records
  \ir migrations/0146_playbook_records.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (146);
\endif

SELECT NOT EXISTS (
  SELECT FROM crossclause.schema_migration WHERE version = 147
) AS apply_playbook_automation \gset

\if :apply_playbook_automation
  \ir migrations/0147_playbook_automation.sql
  INSERT INTO crossclause.schema_migration (version) VALUES (147);
\endif

COMMIT;
