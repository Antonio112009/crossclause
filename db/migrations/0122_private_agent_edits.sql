-- SPDX-License-Identifier: AGPL-3.0-only
-- Open suggestions inherit turn ownership, retention, access revocation and purge.
-- Team proposal records are created only at the point of an explicit decision.
ALTER TABLE crossclause.document_conversation_turn
  ADD COLUMN agent_edits jsonb CHECK (agent_edits IS NULL OR (
    model_usage IS NOT NULL AND model_usage->>'purpose' IS NOT DISTINCT FROM 'drafting'
    AND model_usage->>'field' IN ('clause', 'document')
    AND jsonb_typeof(agent_edits) = 'array' AND jsonb_array_length(agent_edits) <= 8
    AND octet_length(agent_edits::text) <= 262144
  ));

GRANT INSERT (agent_edits) ON crossclause.document_conversation_turn TO crossclause_app;
