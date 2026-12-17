-- SPDX-License-Identifier: AGPL-3.0-only
ALTER TABLE crossclause.letterhead_version
  ADD COLUMN footer text NOT NULL DEFAULT '' CHECK (char_length(footer) <= 64 AND footer !~ '[[:cntrl:]]');

GRANT INSERT (footer) ON crossclause.letterhead_version TO crossclause_app;
