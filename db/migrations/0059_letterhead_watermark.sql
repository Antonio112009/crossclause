-- SPDX-License-Identifier: AGPL-3.0-only
ALTER TABLE crossclause.letterhead_version
  ADD COLUMN watermark text NOT NULL DEFAULT 'none' CHECK (watermark IN ('none', 'draft', 'confidential'));

GRANT INSERT (watermark) ON crossclause.letterhead_version TO crossclause_app;
