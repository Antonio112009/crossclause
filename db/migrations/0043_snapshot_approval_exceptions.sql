-- SPDX-License-Identifier: AGPL-3.0-only
ALTER TABLE crossclause.snapshot_review_return
  ADD COLUMN approval_exceptions jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD CHECK (jsonb_typeof(approval_exceptions) = 'array'
    AND (outcome = 'approved' OR approval_exceptions = '[]'::jsonb));

GRANT INSERT (approval_exceptions) ON crossclause.snapshot_review_return TO crossclause_app;
