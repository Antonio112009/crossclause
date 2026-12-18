-- SPDX-License-Identifier: AGPL-3.0-only
ALTER TABLE crossclause.letterhead_version ADD COLUMN show_contents boolean NOT NULL DEFAULT false;

GRANT INSERT (show_contents) ON crossclause.letterhead_version TO crossclause_app;
