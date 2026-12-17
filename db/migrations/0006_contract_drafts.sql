-- SPDX-License-Identifier: AGPL-3.0-only
CREATE TABLE crossclause.contract (
  organisation_id uuid NOT NULL,
  project_id uuid NOT NULL,
  contract_id uuid NOT NULL,
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 160),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  head_revision integer NOT NULL DEFAULT 1 CHECK (head_revision > 0),
  PRIMARY KEY (organisation_id, project_id, contract_id),
  FOREIGN KEY (organisation_id, project_id) REFERENCES crossclause.project,
  FOREIGN KEY (organisation_id, created_by) REFERENCES crossclause.membership
);

CREATE TABLE crossclause.contract_revision (
  organisation_id uuid NOT NULL,
  project_id uuid NOT NULL,
  contract_id uuid NOT NULL,
  revision integer NOT NULL CHECK (revision > 0),
  request_id uuid NOT NULL,
  draft jsonb NOT NULL CHECK (jsonb_typeof(draft) = 'object'),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organisation_id, project_id, contract_id, revision),
  UNIQUE (organisation_id, project_id, contract_id, request_id),
  FOREIGN KEY (organisation_id, project_id, contract_id) REFERENCES crossclause.contract,
  FOREIGN KEY (organisation_id, created_by) REFERENCES crossclause.membership
);

ALTER TABLE crossclause.contract ADD CONSTRAINT contract_head_exists
  FOREIGN KEY (organisation_id, project_id, contract_id, head_revision)
  REFERENCES crossclause.contract_revision (organisation_id, project_id, contract_id, revision)
  DEFERRABLE INITIALLY DEFERRED;

CREATE FUNCTION crossclause.can_edit_project(project_organisation_id uuid, requested_project_id uuid)
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SET search_path = pg_catalog
AS $permission$
  SELECT EXISTS (
    SELECT FROM crossclause.project AS project
    JOIN crossclause.membership AS membership USING (organisation_id)
    WHERE project.organisation_id = project_organisation_id
      AND project.project_id = requested_project_id
      AND membership.permission_role IN ('owner', 'editor')
  )
$permission$;

REVOKE ALL ON FUNCTION crossclause.can_edit_project(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION crossclause.can_edit_project(uuid, uuid) TO crossclause_app;

ALTER TABLE crossclause.contract ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.contract FORCE ROW LEVEL SECURITY;
ALTER TABLE crossclause.contract_revision ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.contract_revision FORCE ROW LEVEL SECURITY;

CREATE POLICY contract_read_in_project ON crossclause.contract FOR SELECT TO crossclause_app
  USING (EXISTS (
    SELECT FROM crossclause.project AS project
    WHERE project.organisation_id = contract.organisation_id AND project.project_id = contract.project_id
  ));

CREATE POLICY contract_create_editor ON crossclause.contract FOR INSERT TO crossclause_app
  WITH CHECK (
    head_revision = 1
    AND created_by = nullif(current_setting('crossclause.actor_id', true), '')::uuid
    AND crossclause.can_edit_project(organisation_id, project_id)
  );

CREATE POLICY contract_advance_editor ON crossclause.contract FOR UPDATE TO crossclause_app
  USING (crossclause.can_edit_project(organisation_id, project_id))
  WITH CHECK (crossclause.can_edit_project(organisation_id, project_id));

CREATE POLICY contract_revision_read_in_project ON crossclause.contract_revision FOR SELECT TO crossclause_app
  USING (EXISTS (
    SELECT FROM crossclause.contract AS contract
    WHERE contract.organisation_id = contract_revision.organisation_id
      AND contract.project_id = contract_revision.project_id AND contract.contract_id = contract_revision.contract_id
  ));

CREATE POLICY contract_revision_create_editor ON crossclause.contract_revision FOR INSERT TO crossclause_app
  WITH CHECK (
    created_by = nullif(current_setting('crossclause.actor_id', true), '')::uuid
    AND crossclause.can_edit_project(organisation_id, project_id)
  );

GRANT SELECT ON crossclause.contract, crossclause.contract_revision TO crossclause_app;
GRANT INSERT (organisation_id, project_id, contract_id, title, created_by) ON crossclause.contract TO crossclause_app;
GRANT UPDATE (head_revision) ON crossclause.contract TO crossclause_app;
GRANT INSERT (organisation_id, project_id, contract_id, revision, request_id, draft, created_by)
  ON crossclause.contract_revision TO crossclause_app;
