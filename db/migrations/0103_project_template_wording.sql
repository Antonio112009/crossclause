-- SPDX-License-Identifier: AGPL-3.0-only
ALTER TABLE crossclause.project_template
  ADD COLUMN clause_texts text[] NOT NULL DEFAULT '{}'::text[],
  ADD CONSTRAINT project_template_clause_texts_valid CHECK (
    CASE WHEN cardinality(clause_texts) = 0 THEN true
      WHEN array_ndims(clause_texts) = 1 AND array_lower(clause_texts, 1) = 1 THEN
        cardinality(clause_texts) = cardinality(headings)
        AND array_position(clause_texts, NULL) IS NULL
        AND char_length(array_to_string(clause_texts, '')) <= 20000
      ELSE false END
  );

GRANT INSERT (clause_texts) ON crossclause.project_template TO crossclause_app;
