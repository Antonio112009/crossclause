-- SPDX-License-Identifier: AGPL-3.0-only
ALTER TABLE crossclause.contract_revision
  ADD COLUMN copy_review_variables uuid[] NOT NULL DEFAULT '{}',
  ADD CONSTRAINT copy_review_variables_initial_revision
    CHECK (revision = 1 OR cardinality(copy_review_variables) = 0);

GRANT INSERT (copy_review_variables) ON crossclause.contract_revision TO crossclause_app;
