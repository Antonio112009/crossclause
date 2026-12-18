-- SPDX-License-Identifier: AGPL-3.0-only
ALTER TABLE crossclause.letterhead_version
  ADD COLUMN body_font_half_points integer NOT NULL DEFAULT 23 CHECK (body_font_half_points BETWEEN 20 AND 28);

GRANT INSERT (body_font_half_points) ON crossclause.letterhead_version TO crossclause_app;
