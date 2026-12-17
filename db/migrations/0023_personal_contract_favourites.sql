-- SPDX-License-Identifier: AGPL-3.0-only
CREATE TABLE crossclause.contract_favourite (
  organisation_id uuid NOT NULL,
  project_id uuid NOT NULL,
  contract_id uuid NOT NULL,
  account_id uuid NOT NULL REFERENCES crossclause.account ON DELETE CASCADE,
  PRIMARY KEY (organisation_id, project_id, contract_id, account_id),
  FOREIGN KEY (organisation_id, project_id, contract_id) REFERENCES crossclause.contract ON DELETE CASCADE
);

ALTER TABLE crossclause.contract_favourite ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.contract_favourite FORCE ROW LEVEL SECURITY;

CREATE POLICY contract_favourite_own_visible ON crossclause.contract_favourite FOR ALL TO crossclause_app
  USING (
    account_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
    AND EXISTS (
      SELECT FROM crossclause.contract AS c
      WHERE (c.organisation_id, c.project_id, c.contract_id) =
        (contract_favourite.organisation_id, contract_favourite.project_id, contract_favourite.contract_id)
    )
  );

GRANT SELECT, INSERT, DELETE ON crossclause.contract_favourite TO crossclause_app;
