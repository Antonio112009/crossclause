-- SPDX-License-Identifier: AGPL-3.0-only
DO $test$
BEGIN
  IF current_user <> 'crossclause_app' OR session_user <> 'crossclause_app'
     OR pg_has_role(current_user, 'crossclause_migrator', 'MEMBER') THEN
    RAISE EXCEPTION 'OPS-001 the test connection must be the independent application login';
  END IF;
  IF NOT has_column_privilege('crossclause.document_conversation_turn', 'legal_research', 'SELECT')
     OR NOT has_column_privilege('crossclause.document_conversation_turn', 'legal_research', 'INSERT')
     OR has_column_privilege('crossclause.document_conversation_turn', 'legal_research', 'UPDATE')
     OR has_table_privilege('crossclause.document_conversation_turn', 'DELETE') THEN
    RAISE EXCEPTION 'LAW-005 research must inherit the read and append privileges of private conversation turns';
  END IF;
  IF NOT has_column_privilege('crossclause.document_conversation_turn', 'contract_review', 'SELECT')
     OR NOT has_column_privilege('crossclause.document_conversation_turn', 'contract_review', 'INSERT')
     OR has_column_privilege('crossclause.document_conversation_turn', 'contract_review', 'UPDATE') THEN
    RAISE EXCEPTION 'REV-004 review groups must be readable and append-only under the private conversation policies';
  END IF;
  IF NOT has_column_privilege('crossclause.document_conversation_turn', 'review_plan', 'SELECT')
     OR NOT has_column_privilege('crossclause.document_conversation_turn', 'review_plan', 'INSERT')
     OR has_column_privilege('crossclause.document_conversation_turn', 'review_plan', 'UPDATE') THEN
    RAISE EXCEPTION 'AST-001 review plans must share the private transcript and remain append-only';
  END IF;
  IF NOT has_table_privilege('crossclause.dispute_simulation', 'SELECT')
     OR NOT has_column_privilege('crossclause.dispute_simulation', 'state', 'INSERT')
     OR NOT has_column_privilege('crossclause.dispute_simulation', 'state', 'UPDATE')
     OR has_column_privilege('crossclause.dispute_simulation', 'actor_id', 'INSERT')
     OR has_table_privilege('crossclause.dispute_simulation', 'DELETE')
     OR EXISTS (SELECT FROM pg_attribute
       WHERE attrelid = 'crossclause.dispute_simulation'::regclass AND attnum > 0 AND NOT attisdropped
         AND attname <> 'state' AND has_column_privilege(attrelid, attnum, 'UPDATE')) THEN
    RAISE EXCEPTION 'SIM-001 the application may change only private proceedings and cannot reassign their owner or revision';
  END IF;
  IF NOT has_column_privilege('crossclause.company_experience_rule', 'state', 'INSERT')
     OR NOT has_column_privilege('crossclause.company_experience_rule', 'custom', 'INSERT')
     OR NOT has_column_privilege('crossclause.company_experience_rule', 'reviewed', 'INSERT')
     OR has_column_privilege('crossclause.company_experience_rule', 'actor_id', 'INSERT')
     OR has_column_privilege('crossclause.company_experience_rule', 'recorded_at', 'INSERT')
     OR has_any_column_privilege('crossclause.company_experience_rule', 'UPDATE')
     OR has_table_privilege('crossclause.company_experience_rule', 'DELETE')
     OR NOT has_column_privilege('crossclause.contract_experience_check', 'status', 'INSERT')
     OR has_any_column_privilege('crossclause.contract_experience_check', 'UPDATE')
     OR has_table_privilege('crossclause.contract_experience_check', 'DELETE') THEN
    RAISE EXCEPTION 'SIM-004 experience and revision checks must be append-only with protected authorship';
  END IF;
  IF NOT has_table_privilege('crossclause.contract_test', 'SELECT')
     OR NOT has_table_privilege('crossclause.contract_test', 'DELETE')
     OR NOT has_column_privilege('crossclause.contract_test', 'definition', 'UPDATE')
     OR NOT has_column_privilege('crossclause.contract_test', 'pins', 'UPDATE')
     OR EXISTS (SELECT FROM pg_attribute
       WHERE attrelid = 'crossclause.contract_test'::regclass AND attnum > 0 AND NOT attisdropped
         AND attname NOT IN ('definition', 'pins')
         AND (has_column_privilege(attrelid, attnum, 'UPDATE')
           OR (attname NOT IN ('organisation_id', 'project_id', 'contract_id', 'slot')
             AND has_column_privilege(attrelid, attnum, 'INSERT')))) THEN
    RAISE EXCEPTION 'ORG-005 private tests must protect ownership, version and timestamps';
  END IF;
  IF NOT has_column_privilege('crossclause.party_memory', 'statement', 'UPDATE')
     OR has_column_privilege('crossclause.party_memory', 'client_id', 'UPDATE')
     OR has_column_privilege('crossclause.party_memory', 'actor_id', 'INSERT')
     OR has_column_privilege('crossclause.party_memory', 'version', 'UPDATE')
     OR has_any_column_privilege('crossclause.contract_test_run', 'UPDATE')
     OR has_any_column_privilege('crossclause.contract_test_run_slot', 'UPDATE')
     OR has_table_privilege('crossclause.contract_test_run', 'DELETE')
     OR has_column_privilege('crossclause.contract_test_run', 'actor_id', 'INSERT')
     OR has_column_privilege('crossclause.contract_test_run_slot', 'actor_id', 'INSERT')
     OR EXISTS (SELECT FROM crossclause.party_memory)
     OR NOT has_table_privilege('crossclause.party_memory_version', 'SELECT')
     OR has_any_column_privilege('crossclause.party_memory_version', 'INSERT, UPDATE')
     OR has_table_privilege('crossclause.party_memory_version', 'DELETE')
     OR has_any_column_privilege('crossclause.party_memory_conflict', 'UPDATE')
     OR has_table_privilege('crossclause.party_memory_conflict', 'DELETE')
     OR EXISTS (SELECT FROM crossclause.party_memory_version)
     OR EXISTS (SELECT FROM crossclause.party_memory_conflict)
     OR EXISTS (SELECT FROM crossclause.contract_test_run)
     OR EXISTS (SELECT FROM crossclause.contract_test_run_slot) THEN
    RAISE EXCEPTION 'AST-003 memory ownership and REV-016 historical snapshots must be protected';
  END IF;
  IF EXISTS (SELECT FROM crossclause.account)
     OR EXISTS (SELECT FROM crossclause.organisation)
     OR EXISTS (SELECT FROM crossclause.membership) THEN
    RAISE EXCEPTION 'ORG-004 a missing actor and scope must hide all rows';
  END IF;
END
$test$;

BEGIN;
SET LOCAL crossclause.actor_id = '10000000-0000-4000-8000-000000000001';
DO $test$
BEGIN
  IF EXISTS (SELECT FROM crossclause.organisation) OR EXISTS (SELECT FROM crossclause.membership) THEN
    RAISE EXCEPTION 'ORG-004 an actor without a selected organisation must see no organisation data';
  END IF;
END
$test$;
SET LOCAL crossclause.organisation_id = '20000000-0000-4000-8000-000000000001';

DO $test$
BEGIN
  IF (SELECT count(*) FROM crossclause.organisation) <> 1
     OR NOT EXISTS (SELECT FROM crossclause.organisation WHERE isolated)
     OR (SELECT count(*) FROM crossclause.membership) <> 1
     OR NOT EXISTS (SELECT FROM crossclause.membership WHERE permission_role = 'owner')
     OR (SELECT count(*) FROM crossclause.account) <> 1
     OR NOT EXISTS (SELECT FROM crossclause.account WHERE display_name = 'Account A') THEN
    RAISE EXCEPTION 'ORG-004 an active owner must see only their own rows';
  END IF;
  BEGIN
    UPDATE crossclause.organisation SET name = 'Unexpected change';
    RAISE EXCEPTION 'ORG-004 ordinary application role must lack write privileges in this slice';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
  BEGIN
    SELECT FROM crossclause.schema_migration;
    RAISE EXCEPTION 'OPS-001 the migration ledger must be private to the migration role';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
END
$test$;

SET LOCAL crossclause.organisation_id = '20000000-0000-4000-8000-000000000002';
DO $test$
BEGIN
  IF EXISTS (SELECT FROM crossclause.organisation) OR EXISTS (SELECT FROM crossclause.membership) THEN
    RAISE EXCEPTION 'ORG-004 knowing another company identifier must not reveal its rows';
  END IF;
END
$test$;
COMMIT;

DO $test$
BEGIN
  IF EXISTS (SELECT FROM crossclause.account)
     OR EXISTS (SELECT FROM crossclause.organisation)
     OR EXISTS (SELECT FROM crossclause.membership) THEN
    RAISE EXCEPTION 'ORG-004 a reused connection must not inherit the previous transaction scope';
  END IF;
END
$test$;

BEGIN;
SET LOCAL crossclause.actor_id = '10000000-0000-4000-8000-000000000002';
SET LOCAL crossclause.organisation_id = '20000000-0000-4000-8000-000000000002';
DO $test$
BEGIN
  IF (SELECT count(*) FROM crossclause.organisation) <> 1
     OR NOT EXISTS (SELECT FROM crossclause.membership WHERE permission_role = 'reader') THEN
    RAISE EXCEPTION 'ORG-004 the second actor sees their own identically named company only';
  END IF;
END
$test$;
COMMIT;
