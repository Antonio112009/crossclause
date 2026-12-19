-- SPDX-License-Identifier: AGPL-3.0-only
CREATE FUNCTION crossclause.valid_project_template_depths(depths smallint[], heading_count integer)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = pg_catalog
AS $$
  SELECT cardinality(depths) = heading_count AND array_lower(depths, 1) = 1
    AND NOT EXISTS (
      SELECT 1 FROM generate_subscripts(depths, 1) AS item(position)
      WHERE depths[position] IS NULL OR depths[position] < 0
        OR depths[position] > CASE WHEN position = 1 THEN 0 ELSE depths[position - 1] + 1 END
    )
$$;

ALTER TABLE crossclause.project_template
  ADD COLUMN heading_depths smallint[],
  ADD CONSTRAINT project_template_heading_depths_valid CHECK (
    heading_depths IS NULL OR crossclause.valid_project_template_depths(heading_depths, cardinality(headings))
  );

GRANT INSERT (heading_depths) ON crossclause.project_template TO crossclause_app;
