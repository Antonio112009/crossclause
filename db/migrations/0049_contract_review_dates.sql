-- SPDX-License-Identifier: AGPL-3.0-only
ALTER TABLE crossclause.contract_revision
  ADD COLUMN intended_execution_date date
    CHECK (intended_execution_date BETWEEN DATE '0001-01-01' AND DATE '9999-12-31'),
  ADD COLUMN assessment_date date
    CHECK (assessment_date BETWEEN DATE '0001-01-01' AND DATE '9999-12-31');

GRANT INSERT (intended_execution_date, assessment_date) ON crossclause.contract_revision TO crossclause_app;
