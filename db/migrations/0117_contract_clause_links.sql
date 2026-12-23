-- SPDX-License-Identifier: AGPL-3.0-only
-- The draft holds the wording and the link identifier. This table holds where the link leads.
CREATE TABLE crossclause.contract_clause_link (
  organisation_id uuid NOT NULL,
  project_id uuid NOT NULL,
  contract_id uuid NOT NULL,
  link_id uuid NOT NULL,
  target_project_id uuid NOT NULL,
  target_contract_id uuid NOT NULL,
  target_clause_id text NOT NULL CHECK (char_length(target_clause_id) BETWEEN 1 AND 100),
  relationship text NOT NULL
    CHECK (relationship IN ('cross-reference', 'definition', 'exception', 'precedence', 'obligation')),
  confirmed_revision integer NOT NULL CHECK (confirmed_revision > 0),
  confirmed_wording text NOT NULL CHECK (char_length(confirmed_wording) BETWEEN 1 AND 800),
  confirmed_by uuid NOT NULL,
  confirmed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organisation_id, project_id, contract_id, link_id),
  FOREIGN KEY (organisation_id, project_id, contract_id) REFERENCES crossclause.contract,
  FOREIGN KEY (organisation_id, confirmed_by) REFERENCES crossclause.membership,
  CHECK (target_contract_id <> contract_id)
);

-- The destination has no foreign key: purging its project must not depend on, or change, a referring contract.
CREATE INDEX contract_clause_link_target
  ON crossclause.contract_clause_link (organisation_id, target_project_id, target_contract_id);

ALTER TABLE crossclause.contract_clause_link ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.contract_clause_link FORCE ROW LEVEL SECURITY;

CREATE POLICY contract_clause_link_read ON crossclause.contract_clause_link FOR SELECT TO crossclause_app
  USING (EXISTS (
    SELECT FROM crossclause.contract AS source
    WHERE (source.organisation_id, source.project_id, source.contract_id)
      = (contract_clause_link.organisation_id, contract_clause_link.project_id, contract_clause_link.contract_id)
  ));

CREATE POLICY contract_clause_link_add ON crossclause.contract_clause_link FOR INSERT TO crossclause_app
  WITH CHECK (
    crossclause.can_edit_project(organisation_id, project_id)
    AND confirmed_by = nullif(current_setting('crossclause.actor_id', true), '')::uuid
    AND EXISTS (
      SELECT FROM crossclause.contract_revision AS target
      WHERE (target.organisation_id, target.project_id, target.contract_id, target.revision)
        = (contract_clause_link.organisation_id, target_project_id, target_contract_id, confirmed_revision)
    )
  );

CREATE POLICY contract_clause_link_confirm ON crossclause.contract_clause_link FOR UPDATE TO crossclause_app
  USING (crossclause.can_edit_project(organisation_id, project_id))
  WITH CHECK (
    crossclause.can_edit_project(organisation_id, project_id)
    AND confirmed_by = nullif(current_setting('crossclause.actor_id', true), '')::uuid
    AND EXISTS (
      SELECT FROM crossclause.contract_revision AS target
      WHERE (target.organisation_id, target.project_id, target.contract_id, target.revision)
        = (contract_clause_link.organisation_id, target_project_id, target_contract_id, confirmed_revision)
    )
  );

GRANT SELECT ON crossclause.contract_clause_link TO crossclause_app;
GRANT INSERT (organisation_id, project_id, contract_id, link_id, target_project_id, target_contract_id,
  target_clause_id, relationship, confirmed_revision, confirmed_wording, confirmed_by) ON crossclause.contract_clause_link TO crossclause_app;
GRANT UPDATE (confirmed_revision, confirmed_wording, confirmed_by, confirmed_at) ON crossclause.contract_clause_link TO crossclause_app;
