-- SPDX-License-Identifier: AGPL-3.0-only
ALTER TABLE crossclause.contract_revision
  ADD COLUMN company_profile_version integer,
  ADD CONSTRAINT contract_revision_company_profile_fk
    FOREIGN KEY (organisation_id, company_profile_version) REFERENCES crossclause.company_profile_version;

GRANT INSERT (company_profile_version) ON crossclause.contract_revision TO crossclause_app;
