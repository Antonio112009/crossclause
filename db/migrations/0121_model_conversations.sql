-- SPDX-License-Identifier: AGPL-3.0-only
-- Keep transcripts under the existing private conversation policies and project purge.
ALTER TABLE crossclause.document_conversation_turn
  ADD COLUMN model_usage jsonb CHECK (
    jsonb_typeof(model_usage) = 'object' AND octet_length(model_usage::text) <= 2048
    AND model_usage ?& ARRAY['model', 'purpose', 'field', 'fields', 'pence', 'inputTokens', 'outputTokens']
    AND jsonb_typeof(model_usage->'fields') = 'array'
  ),
  DROP CONSTRAINT document_conversation_turn_answer_check,
  ADD CONSTRAINT document_conversation_turn_answer_check CHECK (
    char_length(btrim(answer)) BETWEEN 1 AND CASE WHEN model_usage IS NULL THEN 4000 ELSE 524288 END
  );

GRANT INSERT (model_usage) ON crossclause.document_conversation_turn TO crossclause_app;

CREATE INDEX document_model_context ON crossclause.document_conversation_turn
  (organisation_id, project_id, contract_id, actor_id, conversation_id, position DESC)
  WHERE model_usage IS NOT NULL;
