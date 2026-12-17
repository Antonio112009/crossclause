-- SPDX-License-Identifier: AGPL-3.0-only
-- Synthetic sandbox roles. The test container has no network or production volumes.
CREATE ROLE crossclause_migrator LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
CREATE ROLE crossclause_app LOGIN PASSWORD 'crossclause-adapter-fixture' NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
GRANT CREATE ON DATABASE crossclause TO crossclause_migrator;
