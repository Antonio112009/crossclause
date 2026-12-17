-- SPDX-License-Identifier: AGPL-3.0-only
\getenv migrator_password CROSSCLAUSE_MIGRATOR_PASSWORD
\getenv auth_password CROSSCLAUSE_AUTH_PASSWORD
\getenv app_password CROSSCLAUSE_APP_PASSWORD

BEGIN;
SET LOCAL search_path = pg_catalog;
SELECT pg_advisory_xact_lock(2083811304);

SELECT 'CREATE ROLE crossclause_migrator'
  WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'crossclause_migrator') \gexec
SELECT 'CREATE ROLE crossclause_auth_app'
  WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'crossclause_auth_app') \gexec
SELECT 'CREATE ROLE crossclause_app'
  WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'crossclause_app') \gexec

ALTER ROLE crossclause_migrator LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD :'migrator_password';
ALTER ROLE crossclause_auth_app LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD :'auth_password';
ALTER ROLE crossclause_app LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD :'app_password';
GRANT CREATE ON DATABASE crossclause TO crossclause_migrator;
COMMIT;
