-- SPDX-License-Identifier: AGPL-3.0-only
ALTER TABLE crossclause.project_template ADD COLUMN published_at timestamptz;
ALTER TABLE crossclause.project_template ALTER COLUMN published_at SET DEFAULT clock_timestamp();
