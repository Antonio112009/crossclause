-- SPDX-License-Identifier: AGPL-3.0-only
CREATE TABLE crossclause.snapshot_schedule_link (
  organisation_id uuid NOT NULL,
  project_id uuid NOT NULL,
  agreement_contract_id uuid NOT NULL,
  agreement_snapshot_id uuid NOT NULL,
  link_id uuid NOT NULL,
  schedule_contract_id uuid NOT NULL,
  schedule_snapshot_id uuid NOT NULL,
  linked_by uuid NOT NULL,
  linked_at timestamptz NOT NULL DEFAULT now(),
  removed_by uuid,
  removed_at timestamptz,
  PRIMARY KEY (organisation_id, project_id, agreement_contract_id, agreement_snapshot_id, link_id),
  FOREIGN KEY (organisation_id, project_id, agreement_contract_id, agreement_snapshot_id)
    REFERENCES crossclause.contract_snapshot,
  FOREIGN KEY (organisation_id, project_id, schedule_contract_id, schedule_snapshot_id)
    REFERENCES crossclause.contract_snapshot,
  FOREIGN KEY (organisation_id, linked_by) REFERENCES crossclause.membership,
  FOREIGN KEY (organisation_id, removed_by) REFERENCES crossclause.membership,
  CHECK (agreement_contract_id <> schedule_contract_id),
  CHECK ((removed_at IS NULL) = (removed_by IS NULL))
);

CREATE UNIQUE INDEX active_snapshot_schedule ON crossclause.snapshot_schedule_link
  (organisation_id, project_id, agreement_contract_id, agreement_snapshot_id, schedule_contract_id, schedule_snapshot_id)
  WHERE removed_at IS NULL;

ALTER TABLE crossclause.snapshot_schedule_link ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.snapshot_schedule_link FORCE ROW LEVEL SECURITY;

CREATE POLICY snapshot_schedule_read_project ON crossclause.snapshot_schedule_link FOR SELECT TO crossclause_app
  USING (EXISTS (SELECT FROM crossclause.project AS project
    WHERE (project.organisation_id, project.project_id) = (snapshot_schedule_link.organisation_id, snapshot_schedule_link.project_id)));

CREATE POLICY snapshot_schedule_add_editor ON crossclause.snapshot_schedule_link FOR INSERT TO crossclause_app
  WITH CHECK (
    crossclause.can_edit_project(organisation_id, project_id)
    AND linked_by = nullif(current_setting('crossclause.actor_id', true), '')::uuid
    AND removed_at IS NULL
  );

CREATE POLICY snapshot_schedule_remove_editor ON crossclause.snapshot_schedule_link FOR UPDATE TO crossclause_app
  USING (removed_at IS NULL AND crossclause.can_edit_project(organisation_id, project_id))
  WITH CHECK (
    crossclause.can_edit_project(organisation_id, project_id)
    AND removed_by = nullif(current_setting('crossclause.actor_id', true), '')::uuid
    AND removed_at = now()
  );

GRANT SELECT ON crossclause.snapshot_schedule_link TO crossclause_app;
GRANT INSERT (organisation_id, project_id, agreement_contract_id, agreement_snapshot_id, link_id,
  schedule_contract_id, schedule_snapshot_id, linked_by) ON crossclause.snapshot_schedule_link TO crossclause_app;
GRANT UPDATE (removed_at, removed_by) ON crossclause.snapshot_schedule_link TO crossclause_app;
