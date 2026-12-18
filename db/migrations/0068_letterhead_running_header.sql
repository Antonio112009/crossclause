-- SPDX-License-Identifier: AGPL-3.0-only
ALTER TABLE crossclause.letterhead_version
  ADD COLUMN running_header text NOT NULL DEFAULT ''
    CHECK (char_length(running_header) <= 64 AND running_header !~ '[[:cntrl:]]');

GRANT INSERT (running_header) ON crossclause.letterhead_version TO crossclause_app;
