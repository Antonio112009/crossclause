-- SPDX-License-Identifier: AGPL-3.0-only
-- Older sessions have no evidence of a factor check in this session.
ALTER TABLE crossclause_auth."session" ADD COLUMN "factorVerified" boolean NOT NULL DEFAULT false;
