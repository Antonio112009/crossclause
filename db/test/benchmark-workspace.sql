-- SPDX-License-Identifier: AGPL-3.0-only
BEGIN;

INSERT INTO crossclause_auth."user" (id, name, email, "emailVerified")
SELECT md5('bench-actor-' || number)::uuid, 'Fixture editor ' || number, 'editor-' || number || '@example.test', false
FROM generate_series(1, 10) AS number;

\if :{?fixture_password_hash}
INSERT INTO crossclause_auth."account" ("accountId", "providerId", "userId", password, "updatedAt")
SELECT id::text, 'credential', id, :'fixture_password_hash', now()
FROM crossclause_auth."user"
WHERE email = ANY (ARRAY(SELECT 'editor-' || number || '@example.test' FROM generate_series(1, 10) AS number));
\endif

INSERT INTO crossclause.account (account_id, auth_user_id, display_name)
SELECT md5('bench-actor-' || number)::uuid, md5('bench-actor-' || number)::uuid, 'Fixture editor ' || number
FROM generate_series(1, 10) AS number;

INSERT INTO crossclause.organisation (organisation_id, name)
VALUES (md5('bench-organisation')::uuid, 'Synthetic benchmark organisation');

INSERT INTO crossclause.membership (organisation_id, account_id, permission_role)
SELECT md5('bench-organisation')::uuid, md5('bench-actor-' || number)::uuid,
  CASE WHEN number = 1 THEN 'owner' ELSE 'editor' END
FROM generate_series(1, 10) AS number;

INSERT INTO crossclause.project (organisation_id, project_id, name, created_by)
SELECT md5('bench-organisation')::uuid, md5('bench-project-' || number)::uuid,
  'Fictional contract project ' || number, md5('bench-actor-1')::uuid
FROM generate_series(1, 10) AS number;

INSERT INTO crossclause.project_grant (organisation_id, project_id, account_id)
SELECT md5('bench-organisation')::uuid, md5('bench-project-' || project)::uuid, md5('bench-actor-' || actor)::uuid
FROM generate_series(1, 10) AS project CROSS JOIN generate_series(2, 10) AS actor;

INSERT INTO crossclause.contract (organisation_id, project_id, contract_id, title, created_by)
SELECT md5('bench-organisation')::uuid, md5('bench-project-' || ((number - 1) % 10 + 1))::uuid,
  md5('bench-contract-' || number)::uuid, 'Fictional services agreement ' || number, md5('bench-actor-1')::uuid
FROM generate_series(1, :contracts) AS number;

INSERT INTO crossclause.contract_revision
  (organisation_id, project_id, contract_id, revision, request_id, draft, created_by)
SELECT c.organisation_id, c.project_id, c.contract_id, 1, md5('bench-request-' || number)::uuid,
  jsonb_build_object('version', 3, 'order', outline.ids, 'clauses', outline.clauses), c.created_by
FROM generate_series(1, :contracts) AS number
JOIN crossclause.contract AS c ON c.contract_id = md5('bench-contract-' || number)::uuid
CROSS JOIN LATERAL (
  SELECT jsonb_agg(clause.id ORDER BY clause.position) AS ids,
    jsonb_object_agg(clause.id, jsonb_build_object(
      'type', 'doc', 'attrs', jsonb_build_object('title', 'Service provision ' || clause.position),
      'content', jsonb_build_array(jsonb_build_object(
        'type', 'paragraph', 'content', jsonb_build_array(jsonb_build_object(
          'type', 'text', 'text', format('Fictional supply obligations for agreement %s, clause %s. %s',
            number, clause.position, CASE WHEN clause.position = 2 AND number % 5 = 0 THEN 'Sycamore schedule.' ELSE
              'The parties will record the handover date in writing.' END
          )
        ))
      ))
    )) AS clauses
  FROM (
    SELECT 'clause-' || md5('bench-contract-' || number || '-clause-' || position)::uuid AS id, position
    FROM generate_series(1, 100) AS position
  ) AS clause
) AS outline;

\if :{?fixture_password_hash}
INSERT INTO crossclause.contract_snapshot (organisation_id, project_id, contract_id, snapshot_id, revision, named_by, name)
SELECT c.organisation_id, c.project_id, c.contract_id, md5('bench-snapshot-' || number)::uuid, 1,
  md5('bench-actor-' || number)::uuid, 'Synthetic fixed review'
FROM generate_series(1, 10) AS number
JOIN crossclause.contract AS c ON c.contract_id = md5('bench-contract-' || number)::uuid;
\endif

COMMIT;
ANALYZE crossclause.project;
ANALYZE crossclause.contract;
ANALYZE crossclause.contract_revision;
