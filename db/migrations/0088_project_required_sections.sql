-- SPDX-License-Identifier: AGPL-3.0-only
ALTER TABLE crossclause.project_template
  ADD COLUMN required_sections smallint[] NOT NULL DEFAULT '{}',
  ADD CONSTRAINT project_template_required_sections_valid CHECK (
    cardinality(required_sections) <= cardinality(headings)
    AND array_position(required_sections, NULL) IS NULL
    AND 1 <= ALL(required_sections)
    AND cardinality(headings) >= ALL(required_sections)
  );

ALTER TABLE crossclause.contract
  ADD COLUMN required_outline jsonb,
  ADD CONSTRAINT contract_required_outline_valid CHECK (
    required_outline IS NULL OR (project_template_id IS NOT NULL AND coalesce(
      jsonb_typeof(required_outline) = 'object'
      AND jsonb_typeof(required_outline->'sections') = 'array'
      AND jsonb_array_length(required_outline->'sections') BETWEEN 1 AND 40, false
    ))
  );

GRANT INSERT (required_sections) ON crossclause.project_template TO crossclause_app;
GRANT INSERT (required_outline) ON crossclause.contract TO crossclause_app;
