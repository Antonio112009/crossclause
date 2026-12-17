-- SPDX-License-Identifier: AGPL-3.0-only
-- Synthetic sandbox roles. The test container has no network or production volumes.
CREATE ROLE crossclause_migrator LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
CREATE ROLE crossclause_app LOGIN PASSWORD 'crossclause-adapter-fixture' NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
CREATE ROLE crossclause_auth_app LOGIN PASSWORD 'crossclause-auth-fixture' NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
ALTER ROLE crossclause_migrator PASSWORD 'crossclause-migrator-fixture';
GRANT CREATE ON DATABASE crossclause TO crossclause_migrator;
