-- SPDX-License-Identifier: AGPL-3.0-only
SELECT to_regclass('crossclause.integrity_deletion_outcome') IS NOT NULL AS has_run_outcomes,
  to_regclass('crossclause.discussion_deletion_outcome') IS NOT NULL AS has_discussion_outcomes,
  to_regclass('crossclause.project_deletion_operation') IS NOT NULL AS has_project_outcomes
\gset

\set incomplete_runs false
\set incomplete_discussions false
\set incomplete_projects false
\if :has_run_outcomes
  SELECT EXISTS (
    SELECT FROM crossclause.integrity_deletion_outcome AS outcome
    JOIN crossclause.integrity_deletion_request AS request USING (organisation_id, project_id, request_id)
    WHERE outcome.decision = 'completed' AND NOT EXISTS (
      SELECT FROM pg_temp.retention_deletions AS entry
      WHERE entry.kind = 'integrity-run' AND
        (entry.organisation_id, entry.project_id, entry.contract_id, entry.entity_id) =
        (request.organisation_id, request.project_id, request.contract_id, request.run_id)
    )
  ) AS incomplete_runs
  \gset
\endif
\if :has_discussion_outcomes
  SELECT EXISTS (
    SELECT FROM crossclause.discussion_deletion_outcome AS outcome
    JOIN crossclause.discussion_deletion_request AS request USING (organisation_id, project_id, request_id)
    WHERE outcome.decision = 'completed' AND NOT EXISTS (
      SELECT FROM pg_temp.retention_deletions AS entry
      WHERE entry.kind = 'clause-discussion' AND
        (entry.organisation_id, entry.project_id, entry.contract_id, entry.entity_id) =
        (request.organisation_id, request.project_id, request.contract_id, request.note_id)
    )
  ) AS incomplete_discussions
  \gset
\endif
\if :has_project_outcomes
  SELECT EXISTS (
    SELECT FROM crossclause.project_deletion_operation AS operation
    WHERE operation.decision = 'completed' AND NOT EXISTS (
      SELECT FROM pg_temp.retention_deletions AS entry
      WHERE entry.kind = 'archived-project' AND
        (entry.organisation_id, entry.project_id, entry.source_created_at) =
        (operation.organisation_id, operation.project_id, operation.source_created_at)
    )
  ) AS incomplete_projects
  \gset
\endif
SELECT :'incomplete_runs'::boolean OR :'incomplete_discussions'::boolean OR :'incomplete_projects'::boolean AS journal_incomplete
\gset

\set removed_runs 0
\set removed_discussions 0
\set removed_projects 0
\if :journal_incomplete
  \echo incomplete-journal
\else
  SELECT to_regclass('crossclause.integrity_run') IS NOT NULL
      AND EXISTS (SELECT FROM pg_temp.retention_deletions WHERE kind = 'integrity-run') AS replay_runs,
    to_regclass('crossclause.clause_note') IS NOT NULL
      AND EXISTS (SELECT FROM pg_temp.retention_deletions WHERE kind = 'clause-discussion') AS replay_discussions,
    to_regclass('crossclause.project') IS NOT NULL
      AND EXISTS (SELECT FROM pg_temp.retention_deletions WHERE kind = 'archived-project') AS replay_projects
  \gset

  \if :replay_runs
    SELECT to_regclass('crossclause.integrity_run_receipt') IS NOT NULL AS has_receipts,
      EXISTS (
        SELECT FROM pg_catalog.pg_attribute
        WHERE attrelid = to_regclass('crossclause.integrity_run') AND attname = 'retry_of' AND NOT attisdropped
      ) AS has_retries
    \gset
    \if :has_receipts
      DELETE FROM crossclause.integrity_run_receipt AS receipt
      USING pg_temp.retention_deletions AS entry
      WHERE entry.kind = 'integrity-run' AND
        (receipt.organisation_id, receipt.project_id, receipt.contract_id, receipt.run_id) =
        (entry.organisation_id, entry.project_id, entry.contract_id, entry.entity_id);
    \endif

    \if :has_retries
      UPDATE crossclause.integrity_run AS retry
      SET retry_of = NULL
      FROM pg_temp.retention_deletions AS entry
      WHERE entry.kind = 'integrity-run' AND
        (retry.organisation_id, retry.project_id, retry.contract_id, retry.retry_of) =
        (entry.organisation_id, entry.project_id, entry.contract_id, entry.entity_id);
    \endif

    WITH removed AS (
      DELETE FROM crossclause.integrity_run AS run
      USING pg_temp.retention_deletions AS entry
      WHERE entry.kind = 'integrity-run' AND
        (run.organisation_id, run.project_id, run.contract_id, run.run_id) =
        (entry.organisation_id, entry.project_id, entry.contract_id, entry.entity_id)
      RETURNING 1
    )
    SELECT count(*) AS removed_runs FROM removed
    \gset
  \endif

  \if :replay_discussions
    SELECT to_regclass('crossclause.clause_note_activity') IS NOT NULL AS has_activity,
      to_regclass('crossclause.clause_note_reaction') IS NOT NULL AS has_reactions
    \gset
    \if :has_activity
      -- The receipt foreign key cascades when its activity is deleted.
      DELETE FROM crossclause.clause_note_activity AS activity
      USING pg_temp.retention_deletions AS entry
      WHERE entry.kind = 'clause-discussion' AND
        (activity.organisation_id, activity.project_id, activity.contract_id, activity.note_id) =
        (entry.organisation_id, entry.project_id, entry.contract_id, entry.entity_id);
    \endif

    \if :has_reactions
      DELETE FROM crossclause.clause_note_reaction AS reaction
      USING pg_temp.retention_deletions AS entry
      WHERE entry.kind = 'clause-discussion' AND
        (reaction.organisation_id, reaction.project_id, reaction.contract_id, reaction.note_id) =
        (entry.organisation_id, entry.project_id, entry.contract_id, entry.entity_id);
    \endif

    WITH removed AS (
      DELETE FROM crossclause.clause_note AS note
      USING pg_temp.retention_deletions AS entry
      WHERE entry.kind = 'clause-discussion' AND
        (note.organisation_id, note.project_id, note.contract_id, note.note_id) =
        (entry.organisation_id, entry.project_id, entry.contract_id, entry.entity_id)
      RETURNING 1
    )
    SELECT count(*) AS removed_discussions FROM removed
    \gset
  \endif

  \if :replay_projects
    SELECT count(*) AS removed_projects FROM (
      SELECT DISTINCT organisation_id, project_id, source_created_at
      FROM pg_temp.retention_deletions WHERE kind = 'archived-project'
    ) AS project
    WHERE pg_temp.purge_project_data(project.organisation_id, project.project_id, project.source_created_at)
    \gset
  \endif

  SELECT :'removed_runs'::bigint, :'removed_discussions'::bigint, :'removed_projects'::bigint;
\endif
