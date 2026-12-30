-- SPDX-License-Identifier: AGPL-3.0-only
-- Inherit the private turn's author, checked revision, access policies and purge.
-- A preliminary assessment can stand on its own without any proposed edits.
ALTER TABLE crossclause.document_conversation_turn
  ADD COLUMN legal_research jsonb CHECK (legal_research IS NULL OR (
    model_usage IS NOT NULL AND model_usage->>'purpose' = 'drafting'
    AND model_usage->>'field' = 'clause' AND clause IS NOT NULL
    AND model_usage->'fields' @> '["question", "clause"]'::jsonb
    AND jsonb_typeof(legal_research) = 'object' AND octet_length(legal_research::text) <= 65536
    AND jsonb_typeof(legal_research->'topic') = 'string'
    AND jsonb_typeof(legal_research->'assessment') = 'string'
    AND jsonb_typeof(legal_research->'retrieved') = 'string'
    AND jsonb_typeof(legal_research->'cases') IN ('array', 'null')
    AND jsonb_typeof(legal_research->'statutes') = 'array'
    AND jsonb_array_length(legal_research->'statutes') BETWEEN 1 AND 5
    AND jsonb_typeof(legal_research->'sources') = 'array'
    AND jsonb_array_length(legal_research->'sources') BETWEEN 1 AND jsonb_array_length(legal_research->'statutes')
  ) IS TRUE);

GRANT INSERT (legal_research) ON crossclause.document_conversation_turn TO crossclause_app;
