-- SPDX-License-Identifier: AGPL-3.0-only
ALTER TABLE crossclause.letterhead_version
  ADD COLUMN list_indent_points integer NOT NULL DEFAULT 18 CHECK (list_indent_points IN (12, 18, 24)),
  ADD COLUMN footnote_font_half_points integer CHECK (footnote_font_half_points BETWEEN 16 AND 24);

GRANT INSERT (list_indent_points, footnote_font_half_points) ON crossclause.letterhead_version TO crossclause_app;
