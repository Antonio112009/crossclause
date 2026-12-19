-- SPDX-License-Identifier: AGPL-3.0-only
BEGIN;
\set recovery_outsider '10000000-0000-4000-8000-000000000099'
\set recovery_organisation '10000000-0000-4000-8000-000000000098'

INSERT INTO crossclause_auth."user" (id, name, email, "emailVerified")
VALUES (:'recovery_outsider', 'Recovery fixture outsider', 'recovery-outsider@example.test', false);

INSERT INTO crossclause_auth."account" ("accountId", "providerId", "userId", password, "updatedAt")
VALUES (:'recovery_outsider', 'credential', :'recovery_outsider', :'fixture_password_hash', now());

INSERT INTO crossclause.account (account_id, auth_user_id, display_name)
VALUES (:'recovery_outsider', :'recovery_outsider', 'Recovery fixture outsider');

INSERT INTO crossclause.organisation (organisation_id, name)
VALUES (:'recovery_organisation', 'Separate recovery fixture organisation');

INSERT INTO crossclause.membership (organisation_id, account_id, permission_role)
VALUES (:'recovery_organisation', :'recovery_outsider', 'owner');
COMMIT;
