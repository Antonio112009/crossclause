-- SPDX-License-Identifier: AGPL-3.0-only
ALTER TABLE crossclause.contract
  ADD COLUMN folder_id uuid,
  ADD COLUMN folder_version integer NOT NULL DEFAULT 1 CHECK (folder_version > 0),
  ADD CONSTRAINT contract_same_project_folder
    FOREIGN KEY (organisation_id, project_id, folder_id) REFERENCES crossclause.project_folder;

CREATE INDEX contract_by_folder ON crossclause.contract (organisation_id, project_id, folder_id, title, contract_id);

GRANT UPDATE (folder_id, folder_version) ON crossclause.contract TO crossclause_app;
