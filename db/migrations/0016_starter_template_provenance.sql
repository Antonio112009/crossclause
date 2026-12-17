-- SPDX-License-Identifier: AGPL-3.0-only
ALTER TABLE crossclause.contract
  ADD COLUMN starter_template_id text,
  ADD COLUMN starter_template_version integer,
  ADD CONSTRAINT starter_template_reference CHECK (
    (starter_template_id IS NULL AND starter_template_version IS NULL)
    OR (starter_template_id IS NOT NULL AND starter_template_version IS NOT NULL
      AND starter_template_id ~ '^[a-z0-9][a-z0-9-]{0,63}$' AND starter_template_version > 0)
  );

GRANT INSERT (starter_template_id, starter_template_version) ON crossclause.contract TO crossclause_app;
