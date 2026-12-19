-- SPDX-License-Identifier: AGPL-3.0-only
ALTER TABLE crossclause.project_template
  ADD COLUMN drafting_defaults jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD CONSTRAINT project_template_drafting_defaults_valid CHECK (
    CASE WHEN jsonb_typeof(drafting_defaults) = 'object' THEN
      drafting_defaults - ARRAY['transactionType', 'ourRole'] = '{}'::jsonb
      AND (NOT (drafting_defaults ? 'transactionType') OR (
        jsonb_typeof(drafting_defaults->'transactionType') = 'string'
        AND char_length(drafting_defaults->>'transactionType') BETWEEN 1 AND 160
      ))
      AND (NOT (drafting_defaults ? 'ourRole') OR (
        jsonb_typeof(drafting_defaults->'ourRole') = 'string'
        AND char_length(drafting_defaults->>'ourRole') BETWEEN 1 AND 120
      ))
    ELSE false END
  );

GRANT INSERT (drafting_defaults) ON crossclause.project_template TO crossclause_app;
