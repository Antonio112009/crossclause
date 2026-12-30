-- SPDX-License-Identifier: AGPL-3.0-only
-- Approval to analyse an agreement or negotiation does not imply permission
-- to share correspondence and selected evidence. Leave existing rows alone.
ALTER TABLE crossclause.ai_policy_version
  DROP CONSTRAINT ai_policy_version_fields_check,
  ADD CONSTRAINT ai_policy_version_fields_check
    CHECK (fields <@ ARRAY['question', 'clause', 'document', 'history', 'negotiation', 'deal']);
