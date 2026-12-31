-- SPDX-License-Identifier: AGPL-3.0-only
-- The original inline constraint received a PostgreSQL-generated name.
DO $migration$
DECLARE previous name;
BEGIN
  SELECT conname INTO STRICT previous FROM pg_constraint
    WHERE conrelid = 'crossclause.document_conversation_turn'::regclass
      AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%jsonb_array_length%review_plan%';
  EXECUTE format('ALTER TABLE crossclause.document_conversation_turn DROP CONSTRAINT %I', previous);
END
$migration$;

ALTER TABLE crossclause.document_conversation_turn ADD CONSTRAINT private_review_plan_shape CHECK (
    jsonb_typeof(review_plan) = 'object' AND octet_length(review_plan::text) <= 2048
    AND review_plan ?& ARRAY['id', 'steps', 'stepIndex', 'revision', 'role', 'maxPence']
    AND jsonb_typeof(review_plan->'steps') = 'array'
    AND jsonb_array_length(review_plan->'steps') BETWEEN 1 AND 8
    AND (review_plan->>'stepIndex')::integer BETWEEN 0 AND jsonb_array_length(review_plan->'steps') - 1
    AND (review_plan->>'revision')::integer = revision
  );
