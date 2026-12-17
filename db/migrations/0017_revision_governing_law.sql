-- SPDX-License-Identifier: AGPL-3.0-only
ALTER TABLE crossclause.contract_revision
  ADD COLUMN governing_law_code text,
  ADD COLUMN governing_law_custom_name text,
  ADD CONSTRAINT governing_law_selection CHECK (
    (governing_law_code IS NULL AND governing_law_custom_name IS NULL)
    OR (governing_law_code IS NOT NULL AND (
      (governing_law_code IN ('EW', 'SC', 'NI') AND governing_law_custom_name IS NULL)
      OR (governing_law_code = 'other' AND governing_law_custom_name IS NOT NULL
        AND char_length(btrim(governing_law_custom_name)) BETWEEN 1 AND 120)
    ))
  );

GRANT INSERT (governing_law_code, governing_law_custom_name) ON crossclause.contract_revision TO crossclause_app;
