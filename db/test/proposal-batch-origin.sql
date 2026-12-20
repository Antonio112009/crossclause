-- SPDX-License-Identifier: AGPL-3.0-only
BEGIN;

SELECT gen_random_uuid() AS origin_project, gen_random_uuid() AS origin_batch, gen_random_uuid() AS origin_proposal,
       gen_random_uuid() AS origin_rationale \gset

INSERT INTO crossclause.project (organisation_id, project_id, name, created_by)
VALUES ('20000000-0000-4000-8000-000000000001', :'origin_project', 'Origin upgrade fixture', '10000000-0000-4000-8000-000000000001');

INSERT INTO crossclause.contract (organisation_id, project_id, contract_id, title, created_by, head_revision)
VALUES ('20000000-0000-4000-8000-000000000001', :'origin_project', '40000000-0000-4000-8000-000000000041',
  'Origin upgrade agreement', '10000000-0000-4000-8000-000000000001', 3);

INSERT INTO crossclause.contract_revision (organisation_id, project_id, contract_id, revision, request_id, draft, created_by, draft_edited)
SELECT '20000000-0000-4000-8000-000000000001', :'origin_project', '40000000-0000-4000-8000-000000000041',
  revision, CASE WHEN revision = 2 THEN :'origin_batch'::uuid ELSE gen_random_uuid() END,
  jsonb_build_object('version', 3, 'order', jsonb_build_array('definitions'),
    'clauses', jsonb_build_object('definitions', jsonb_build_object('type', 'doc',
      'content', jsonb_build_array(jsonb_build_object('type', 'paragraph',
        'content', jsonb_build_array(jsonb_build_object('type', 'text', 'text', wording))))))),
  '10000000-0000-4000-8000-000000000001', revision > 1
FROM (VALUES (1, 'Original'), (2, 'Accepted'), (3, 'Ordinary edit')) AS fixture(revision, wording);

INSERT INTO crossclause.clause_change_proposal
  (organisation_id, project_id, contract_id, proposal_id, proposal_number, clause_id, base_revision, range_start,
    range_end, original_text, replacement_text, reason, expected_effect, sources, author_id, author_name)
VALUES ('20000000-0000-4000-8000-000000000001', :'origin_project', '40000000-0000-4000-8000-000000000041',
  :'origin_proposal', 1, 'definitions', 1, 1, 9, 'Original', 'Accepted', 'Fixture reason', 'Fixture effect', '[]',
  '10000000-0000-4000-8000-000000000001', 'Account A');

INSERT INTO crossclause.clause_rationale
  (organisation_id, project_id, contract_id, clause_id, revision, entry_id, outcome, reason, sources, author_id, author_name)
VALUES ('20000000-0000-4000-8000-000000000001', :'origin_project', '40000000-0000-4000-8000-000000000041',
  'definitions', 2, :'origin_rationale', 'change', 'Fixture reason', '[]', '10000000-0000-4000-8000-000000000001', 'Account A');

INSERT INTO crossclause.clause_proposal_decision
  (organisation_id, project_id, contract_id, batch_id, proposal_id, reviewed_revision, applied_revision, rationale_id,
    status, author_id, author_name)
VALUES ('20000000-0000-4000-8000-000000000001', :'origin_project', '40000000-0000-4000-8000-000000000041',
  :'origin_batch', :'origin_proposal', 1, 2, :'origin_rationale', 'accepted', '10000000-0000-4000-8000-000000000001', 'Account A');

ALTER TABLE crossclause.contract_revision DROP COLUMN proposal_batch;
SET LOCAL ROLE crossclause_migrator;
\ir ../migrations/0111_contract_proposal_batch_origin.sql
RESET ROLE;

DO $verify$
BEGIN
  IF (SELECT array_agg(proposal_batch ORDER BY revision) FROM crossclause.contract_revision
    WHERE contract_id = '40000000-0000-4000-8000-000000000041') IS DISTINCT FROM ARRAY[false, true, false] THEN
    RAISE EXCEPTION 'Only the revision created by the accepted batch should carry its origin';
  END IF;
END
$verify$;

ROLLBACK;
