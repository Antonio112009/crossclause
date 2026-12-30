-- SPDX-License-Identifier: AGPL-3.0-only
-- The current version remains in party_memory. Capture only values actually
-- replaced after this migration, never assumptions from old test copies.
CREATE TABLE crossclause.party_memory_version (
  organisation_id uuid NOT NULL,
  actor_id uuid NOT NULL,
  fact_id uuid NOT NULL,
  version integer NOT NULL CHECK (version > 0),
  updated_at timestamptz NOT NULL,
  kind text NOT NULL,
  statement text NOT NULL,
  source text NOT NULL,
  PRIMARY KEY (organisation_id, actor_id, fact_id, version),
  FOREIGN KEY (organisation_id, actor_id, fact_id)
    REFERENCES crossclause.party_memory ON DELETE CASCADE
);
ALTER TABLE crossclause.party_memory_version ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.party_memory_version FORCE ROW LEVEL SECURITY;

-- Inherit the live fact's author, agreement and directory link checks.
CREATE POLICY party_memory_version_read ON crossclause.party_memory_version
  FOR SELECT TO crossclause_app USING (EXISTS (
    SELECT FROM crossclause.party_memory m
    WHERE (m.organisation_id, m.actor_id, m.fact_id) =
      (party_memory_version.organisation_id, party_memory_version.actor_id, party_memory_version.fact_id)
  ));
GRANT SELECT ON crossclause.party_memory_version TO crossclause_app;

CREATE POLICY party_memory_version_capture ON crossclause.party_memory_version
  FOR INSERT TO crossclause_migrator WITH CHECK (
    organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
    AND actor_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
  );
CREATE FUNCTION crossclause.capture_party_memory_version() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $capture$
BEGIN
  INSERT INTO crossclause.party_memory_version
    (organisation_id, actor_id, fact_id, version, updated_at, kind, statement, source)
  VALUES (OLD.organisation_id, OLD.actor_id, OLD.fact_id, OLD.version, OLD.updated_at,
          OLD.kind, OLD.statement, OLD.source);
  RETURN NULL;
END
$capture$;
REVOKE ALL ON FUNCTION crossclause.capture_party_memory_version() FROM PUBLIC;
CREATE TRIGGER capture_party_memory_version AFTER UPDATE ON crossclause.party_memory
  FOR EACH ROW EXECUTE FUNCTION crossclause.capture_party_memory_version();
