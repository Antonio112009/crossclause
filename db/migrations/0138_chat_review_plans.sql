-- SPDX-License-Identifier: AGPL-3.0-only
-- Only the server writes plan metadata. A completed check is an ordinary
-- private turn, covered by existing actor and project policies and purge.
ALTER TABLE crossclause.document_conversation_turn
  ADD COLUMN review_plan jsonb CHECK (
    jsonb_typeof(review_plan) = 'object' AND octet_length(review_plan::text) <= 2048
    AND review_plan ?& ARRAY['id', 'steps', 'stepIndex', 'revision', 'role', 'maxPence']
    AND jsonb_typeof(review_plan->'steps') = 'array'
    AND jsonb_array_length(review_plan->'steps') BETWEEN 1 AND 4
    AND (review_plan->>'stepIndex')::integer BETWEEN 0 AND jsonb_array_length(review_plan->'steps') - 1
    AND (review_plan->>'revision')::integer = revision
  );

CREATE UNIQUE INDEX completed_chat_review_step
  ON crossclause.document_conversation_turn
    (organisation_id, project_id, contract_id, actor_id, conversation_id, (review_plan->>'id'), (review_plan->>'stepIndex'))
  WHERE review_plan IS NOT NULL;

GRANT INSERT (review_plan) ON crossclause.document_conversation_turn TO crossclause_app;
