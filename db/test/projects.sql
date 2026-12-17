-- SPDX-License-Identifier: AGPL-3.0-only
INSERT INTO crossclause_auth."user" (id, name, email, "emailVerified") VALUES
  ('10000000-0000-4000-8000-000000000011', 'Project owner B', 'project-owner@example.test', false),
  ('10000000-0000-4000-8000-000000000012', 'Project reader A', 'project-reader@example.test', false);

INSERT INTO crossclause.account (account_id, auth_user_id, display_name) VALUES
  ('10000000-0000-4000-8000-000000000011', '10000000-0000-4000-8000-000000000011', 'Project owner B'),
  ('10000000-0000-4000-8000-000000000012', '10000000-0000-4000-8000-000000000012', 'Project reader A');

INSERT INTO crossclause.membership (organisation_id, account_id, permission_role) VALUES
  ('20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000011', 'owner'),
  ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000012', 'reader');

INSERT INTO crossclause.project (organisation_id, project_id, name, created_by)
  VALUES ('20000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000001',
    'Shared project', '10000000-0000-4000-8000-000000000001');

INSERT INTO crossclause.project_grant (organisation_id, project_id, account_id)
  VALUES ('20000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000001',
    '10000000-0000-4000-8000-000000000012');
