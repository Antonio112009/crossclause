-- SPDX-License-Identifier: AGPL-3.0-only
-- Store only the pair the editor explicitly kept, never the extraction text.
CREATE TABLE crossclause.party_memory_conflict (
  organisation_id uuid NOT NULL,
  actor_id uuid NOT NULL DEFAULT nullif(current_setting('crossclause.actor_id', true), '')::uuid,
  left_id uuid NOT NULL,
  left_version integer NOT NULL DEFAULT 1 CHECK (left_version = 1),
  right_id uuid NOT NULL,
  right_version integer NOT NULL CHECK (right_version > 0),
  CHECK (left_id <> right_id),
  PRIMARY KEY (organisation_id, actor_id, left_id, right_id),
  FOREIGN KEY (organisation_id, actor_id, left_id) REFERENCES crossclause.party_memory ON DELETE CASCADE,
  FOREIGN KEY (organisation_id, actor_id, right_id) REFERENCES crossclause.party_memory ON DELETE CASCADE
);
CREATE INDEX party_memory_conflict_right ON crossclause.party_memory_conflict (organisation_id, actor_id, right_id);
ALTER TABLE crossclause.party_memory_conflict ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.party_memory_conflict FORCE ROW LEVEL SECURITY;

-- Apply both parents' live access checks to reads and writes. A project can
-- have several directory clients, so visibility alone cannot link two facts.
CREATE POLICY party_memory_conflict_private ON crossclause.party_memory_conflict
  FOR ALL TO crossclause_app USING (EXISTS (
    SELECT FROM crossclause.party_memory a
    JOIN crossclause.party_memory b USING (organisation_id, actor_id)
    WHERE (a.organisation_id, a.actor_id, a.fact_id, a.version) =
          (party_memory_conflict.organisation_id, party_memory_conflict.actor_id, left_id, left_version)
      AND (b.fact_id, b.version) = (right_id, right_version)
      AND a.client_id IS NOT DISTINCT FROM b.client_id
  ));
GRANT SELECT ON crossclause.party_memory_conflict TO crossclause_app;
GRANT INSERT (organisation_id, left_id, right_id, right_version) ON crossclause.party_memory_conflict TO crossclause_app;

-- Correction invalidates every explicit link to the previous version.
CREATE POLICY party_memory_conflict_cleanup ON crossclause.party_memory_conflict
  FOR ALL TO crossclause_migrator USING (
    organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
    AND actor_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
  );
CREATE FUNCTION crossclause.remove_party_memory_conflicts() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $cleanup$
BEGIN
  DELETE FROM crossclause.party_memory_conflict
  WHERE (organisation_id, actor_id) = (OLD.organisation_id, OLD.actor_id)
    AND OLD.fact_id IN (left_id, right_id);
  RETURN NULL;
END
$cleanup$;
REVOKE ALL ON FUNCTION crossclause.remove_party_memory_conflicts() FROM PUBLIC;
CREATE TRIGGER remove_party_memory_conflicts AFTER UPDATE ON crossclause.party_memory
  FOR EACH ROW EXECUTE FUNCTION crossclause.remove_party_memory_conflicts();
