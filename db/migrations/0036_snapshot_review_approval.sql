-- SPDX-License-Identifier: AGPL-3.0-only
ALTER TABLE crossclause.snapshot_review_return
  ADD COLUMN outcome text NOT NULL DEFAULT 'returned',
  ADD COLUMN rules_version integer,
  ADD CHECK (
    (outcome = 'returned' AND rules_version IS NULL)
    OR (outcome = 'approved' AND rules_version IS NOT NULL AND rules_version > 0)
  );

GRANT INSERT (outcome, rules_version) ON crossclause.snapshot_review_return TO crossclause_app;
