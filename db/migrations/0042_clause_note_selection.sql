-- SPDX-License-Identifier: AGPL-3.0-only
ALTER TABLE crossclause.clause_note
  ADD COLUMN selection_start integer,
  ADD COLUMN selection_end integer,
  ADD COLUMN selection_quote text,
  ADD CHECK (
    (selection_start IS NULL AND selection_end IS NULL AND selection_quote IS NULL)
    OR (selection_start IS NOT NULL AND selection_end IS NOT NULL AND selection_quote IS NOT NULL
      AND selection_start BETWEEN 1 AND 1000000 AND selection_end BETWEEN selection_start + 1 AND 1000000
      AND selection_end - selection_start <= 500 AND char_length(btrim(selection_quote)) BETWEEN 1 AND 500)
  );

GRANT INSERT (selection_start, selection_end, selection_quote) ON crossclause.clause_note TO crossclause_app;
