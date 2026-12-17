-- SPDX-License-Identifier: AGPL-3.0-only
ALTER TABLE crossclause.letterhead_version ADD COLUMN cover_page boolean NOT NULL DEFAULT false;

GRANT INSERT (cover_page) ON crossclause.letterhead_version TO crossclause_app;
