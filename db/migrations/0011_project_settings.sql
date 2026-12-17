-- SPDX-License-Identifier: AGPL-3.0-only
ALTER TABLE crossclause.project
  ADD COLUMN settings_version integer NOT NULL DEFAULT 1 CHECK (settings_version > 0);

CREATE POLICY project_update_owner ON crossclause.project FOR UPDATE TO crossclause_app
  USING (EXISTS (
    SELECT FROM crossclause.membership AS owner
    WHERE owner.organisation_id = project.organisation_id AND owner.permission_role = 'owner'
  ))
  WITH CHECK (EXISTS (
    SELECT FROM crossclause.membership AS owner
    WHERE owner.organisation_id = project.organisation_id AND owner.permission_role = 'owner'
  ));

GRANT UPDATE (name, settings_version) ON crossclause.project TO crossclause_app;
