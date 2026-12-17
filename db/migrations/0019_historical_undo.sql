-- SPDX-License-Identifier: AGPL-3.0-only
ALTER TABLE crossclause.contract_revision
  ADD COLUMN undoes_revision integer,
  ADD CONSTRAINT contract_revision_undoes_earlier
    CHECK (undoes_revision IS NULL OR (undoes_revision > 1 AND undoes_revision < revision AND restored_from IS NULL)),
  ADD CONSTRAINT contract_revision_undoes_fk
    FOREIGN KEY (organisation_id, project_id, contract_id, undoes_revision) REFERENCES crossclause.contract_revision;

GRANT INSERT (undoes_revision) ON crossclause.contract_revision TO crossclause_app;
