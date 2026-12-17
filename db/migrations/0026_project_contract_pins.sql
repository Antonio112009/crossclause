-- SPDX-License-Identifier: AGPL-3.0-only
ALTER TABLE crossclause.contract ADD COLUMN project_pinned boolean NOT NULL DEFAULT false;

CREATE INDEX project_contract_pinned ON crossclause.contract (organisation_id, project_id, contract_id)
  WHERE project_pinned;

GRANT UPDATE (project_pinned) ON crossclause.contract TO crossclause_app;
