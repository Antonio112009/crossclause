-- SPDX-License-Identifier: AGPL-3.0-only
-- A review belongs to one private reply. Keeping its groups separate from
-- agent_edits prevents an individual decision from detaching a correction.
ALTER TABLE crossclause.document_conversation_turn
  ADD COLUMN contract_review jsonb CHECK (contract_review IS NULL OR (
    model_usage IS NOT NULL AND model_usage->>'purpose' = 'review'
    AND model_usage->>'field' = 'document' AND clause IS NULL
    AND model_usage->'fields' @> '["question", "document"]'::jsonb
    AND model_usage->'fields' <@ '["question", "document"]'::jsonb
    AND model_usage->'historyCount' = '0'::jsonb
    AND agent_edits IS NULL AND legal_research IS NULL
    AND jsonb_typeof(contract_review) = 'object' AND octet_length(contract_review::text) <= 524288
    AND jsonb_typeof(contract_review->'clauseCount') = 'number'
    AND (contract_review->>'clauseCount')::integer >= 2
    AND jsonb_typeof(contract_review->'findings') = 'array'
    AND jsonb_array_length(contract_review->'findings') <= 6
  ) IS TRUE);

GRANT INSERT (contract_review) ON crossclause.document_conversation_turn TO crossclause_app;
