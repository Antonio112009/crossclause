-- SPDX-License-Identifier: AGPL-3.0-only
BEGIN;
DO $fixture$
DECLARE
  scope record;
  project constant uuid := '30000000-0000-4000-8000-000000000033';
  contract constant uuid := '40000000-0000-4000-8000-000000000044';
  snapshot constant uuid := '50000000-0000-4000-8000-000000000055';
  erased_run constant uuid := '60000000-0000-4000-8000-00000000006a';
  survivor constant uuid := '60000000-0000-4000-8000-000000000062';
  historical_queue constant uuid := '60000000-0000-4000-8000-000000000063';
BEGIN
  FOR scope IN SELECT organisation_id, account_id FROM crossclause.membership LOOP
    INSERT INTO crossclause.project (organisation_id, project_id, name, created_by)
    VALUES (scope.organisation_id, project, 'Retention replay fixture', scope.account_id);
    INSERT INTO crossclause.contract (organisation_id, project_id, contract_id, title, created_by)
    VALUES (scope.organisation_id, project, contract, 'Retention replay fixture contract', scope.account_id);
    INSERT INTO crossclause.contract_revision
      (organisation_id, project_id, contract_id, revision, request_id, draft, created_by)
    VALUES (scope.organisation_id, project, contract, 1, gen_random_uuid(), '{}', scope.account_id);
    INSERT INTO crossclause.contract_snapshot
      (organisation_id, project_id, contract_id, snapshot_id, revision, named_by, name)
    VALUES (scope.organisation_id, project, contract, snapshot, 1, scope.account_id, 'Retention replay fixture snapshot');
    INSERT INTO crossclause.integrity_run
      (organisation_id, project_id, contract_id, snapshot_id, run_id, revision, requester_id,
       rules_version, executor_version, checks, status, result, retry_of)
    VALUES
      (scope.organisation_id, project, contract, snapshot, erased_run, 1, scope.account_id,
       1, 1, 1, 'completed', '{"fixture":"original"}', NULL),
      (scope.organisation_id, project, contract, snapshot, survivor, 1, scope.account_id,
       1, 1, 1, 'completed', '{"fixture":"retry"}', erased_run),
      (scope.organisation_id, project, contract, snapshot, historical_queue, 1, scope.account_id,
       1, 1, 1, 'queued', NULL, NULL);
    INSERT INTO crossclause.integrity_run_receipt (organisation_id, project_id, contract_id, run_id, recipient_id)
    VALUES
      (scope.organisation_id, project, contract, erased_run, scope.account_id),
      (scope.organisation_id, project, contract, survivor, scope.account_id);

    -- Reuse the run IDs to verify that the journal distinguishes resource types.
    INSERT INTO crossclause.clause_note
      (organisation_id, project_id, contract_id, note_id, anchor_revision, clause_id, reason, body, author_id, author_name)
    SELECT scope.organisation_id, project, contract, note_id, 1, 'fixture', 'note',
      'Synthetic discussion', scope.account_id, 'Fixture author'
    FROM unnest(ARRAY[erased_run, survivor]) AS note(note_id);
    INSERT INTO crossclause.clause_note_activity
      (organisation_id, project_id, contract_id, note_id, activity_id, position, kind, body, applied, author_id, author_name)
    SELECT scope.organisation_id, project, contract, note_id, note_id, 1, 'reply',
      'Synthetic reply', true, scope.account_id, 'Fixture author'
    FROM unnest(ARRAY[erased_run, survivor]) AS note(note_id);
    INSERT INTO crossclause.clause_note_reaction
      (organisation_id, project_id, contract_id, note_id, author_id, kind, author_name)
    SELECT scope.organisation_id, project, contract, note_id, scope.account_id, 'useful', 'Fixture author'
    FROM unnest(ARRAY[erased_run, survivor]) AS note(note_id);
    INSERT INTO crossclause.clause_reply_receipt
      (organisation_id, project_id, contract_id, note_id, activity_id, recipient_id)
    SELECT scope.organisation_id, project, contract, note_id, note_id, scope.account_id
    FROM unnest(ARRAY[erased_run, survivor]) AS note(note_id);
  END LOOP;
END
$fixture$;
COMMIT;
