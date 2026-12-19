-- SPDX-License-Identifier: AGPL-3.0-only
ALTER TABLE crossclause.letterhead_version
  ADD COLUMN logo_alignment text NOT NULL DEFAULT 'automatic'
    CHECK (logo_alignment IN ('automatic', 'left', 'centre', 'right'));

GRANT INSERT (logo_alignment) ON crossclause.letterhead_version TO crossclause_app;
