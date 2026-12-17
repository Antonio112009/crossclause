-- SPDX-License-Identifier: AGPL-3.0-only
ALTER TABLE crossclause.contract_revision
  ADD COLUMN drafting_brief jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(drafting_brief) = 'object' AND octet_length(drafting_brief::text) <= 8192);

GRANT INSERT (drafting_brief) ON crossclause.contract_revision TO crossclause_app;
