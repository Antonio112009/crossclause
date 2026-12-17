-- SPDX-License-Identifier: AGPL-3.0-only
INSERT INTO crossclause_auth."user" (id, name, email, "emailVerified") VALUES
  ('10000000-0000-4000-8000-000000000001', 'Account A', 'a@example.test', false),
  ('10000000-0000-4000-8000-000000000002', 'Account B', 'b@example.test', false);

INSERT INTO crossclause.account (account_id, auth_user_id, display_name) VALUES
  ('10000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'Account A'),
  ('10000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002', 'Account B');

INSERT INTO crossclause.organisation (organisation_id, name) VALUES
  ('20000000-0000-4000-8000-000000000001', 'Parallel Company'),
  ('20000000-0000-4000-8000-000000000002', 'Parallel Company');

INSERT INTO crossclause.membership (organisation_id, account_id, permission_role) VALUES
  ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'owner'),
  ('20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002', 'reader');
