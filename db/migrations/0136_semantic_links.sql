-- SPDX-License-Identifier: AGPL-3.0-only
-- The affected clause depends on the proposed edit's clause. The document
-- keys survive renumbering, and the revision keys pin the wording checked.
CREATE TABLE crossclause.semantic_link (
  organisation_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL,
  contract_id uuid NOT NULL,
  clause_id text NOT NULL CHECK (length(clause_id) BETWEEN 1 AND 64),
  revision integer NOT NULL,
  target_project_id uuid NOT NULL,
  target_contract_id uuid NOT NULL,
  target_clause_id text NOT NULL CHECK (length(target_clause_id) BETWEEN 1 AND 64),
  target_revision integer NOT NULL,
  actor_id uuid NOT NULL DEFAULT nullif(current_setting('crossclause.actor_id', true), '')::uuid,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  decision text NOT NULL CHECK (decision IN ('confirmed', 'rejected')),
  -- A personal dismissal matches a particular proposal without retaining it.
  dismissal text,
  removed_at timestamptz,
  removed_by uuid,
  PRIMARY KEY (organisation_id, id),
  CHECK ((project_id, contract_id, clause_id) <> (target_project_id, target_contract_id, target_clause_id)),
  CHECK ((decision = 'rejected') = (dismissal IS NOT NULL) AND (dismissal IS NULL OR dismissal ~ '^[0-9a-f]{64}$')),
  CHECK ((removed_at IS NULL) = (removed_by IS NULL) AND (removed_at IS NULL OR decision = 'confirmed')),
  FOREIGN KEY (organisation_id, actor_id) REFERENCES crossclause.membership,
  FOREIGN KEY (organisation_id, removed_by) REFERENCES crossclause.membership,
  FOREIGN KEY (organisation_id, project_id, contract_id, revision)
    REFERENCES crossclause.contract_revision ON DELETE CASCADE,
  FOREIGN KEY (organisation_id, target_project_id, target_contract_id, target_revision)
    REFERENCES crossclause.contract_revision ON DELETE CASCADE
);
CREATE UNIQUE INDEX semantic_link_active ON crossclause.semantic_link
  (organisation_id, project_id, contract_id, clause_id, target_project_id, target_contract_id, target_clause_id)
  WHERE decision = 'confirmed' AND removed_at IS NULL;
CREATE UNIQUE INDEX semantic_link_rejected ON crossclause.semantic_link (organisation_id, actor_id, dismissal)
  WHERE decision = 'rejected';
CREATE INDEX semantic_link_target ON crossclause.semantic_link
  (organisation_id, target_project_id, target_contract_id, target_clause_id);
CREATE INDEX semantic_link_source ON crossclause.semantic_link (organisation_id, project_id, contract_id);

ALTER TABLE crossclause.semantic_link ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.semantic_link FORCE ROW LEVEL SECURITY;

-- Historical test pins may use withdrawn links. No row is visible without
-- access to both contracts. Dismissals are private even between editors.
CREATE POLICY semantic_link_read ON crossclause.semantic_link FOR SELECT TO crossclause_app USING (
  organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
  AND (decision = 'confirmed' OR actor_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid)
  AND EXISTS (SELECT FROM crossclause.contract c WHERE (c.organisation_id, c.project_id, c.contract_id)
    = (semantic_link.organisation_id, semantic_link.project_id, semantic_link.contract_id))
  AND EXISTS (SELECT FROM crossclause.contract c WHERE (c.organisation_id, c.project_id, c.contract_id)
    = (semantic_link.organisation_id, target_project_id, target_contract_id))
);

CREATE POLICY semantic_link_create ON crossclause.semantic_link FOR INSERT TO crossclause_app WITH CHECK (
  organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
  AND actor_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
  AND crossclause.can_edit_project(organisation_id, project_id)
  AND crossclause.can_edit_project(organisation_id, target_project_id)
  AND EXISTS (
    SELECT FROM crossclause.contract c JOIN crossclause.contract_revision r USING (organisation_id, project_id, contract_id)
    WHERE (c.organisation_id, c.project_id, c.contract_id, c.head_revision, r.revision)
      = (semantic_link.organisation_id, semantic_link.project_id, semantic_link.contract_id, semantic_link.revision, semantic_link.revision)
      AND (r.draft -> 'clauses') ? semantic_link.clause_id
  )
  AND EXISTS (
    SELECT FROM crossclause.contract c JOIN crossclause.contract_revision r USING (organisation_id, project_id, contract_id)
    WHERE (c.organisation_id, c.project_id, c.contract_id, c.head_revision, r.revision)
      = (semantic_link.organisation_id, target_project_id, target_contract_id, target_revision, target_revision)
      AND (r.draft -> 'clauses') ? target_clause_id
  )
);

CREATE POLICY semantic_link_withdraw ON crossclause.semantic_link FOR UPDATE TO crossclause_app
  USING (decision = 'confirmed' AND removed_at IS NULL
    AND crossclause.can_edit_project(organisation_id, project_id)
    AND crossclause.can_edit_project(organisation_id, target_project_id))
  WITH CHECK (removed_at IS NOT NULL AND removed_by = nullif(current_setting('crossclause.actor_id', true), '')::uuid);

CREATE FUNCTION crossclause.withdraw_semantic_link() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $withdraw$
BEGIN
  NEW.removed_by := nullif(current_setting('crossclause.actor_id', true), '')::uuid;
  NEW.removed_at := clock_timestamp();
  RETURN NEW;
END
$withdraw$;
REVOKE ALL ON FUNCTION crossclause.withdraw_semantic_link() FROM PUBLIC;
CREATE TRIGGER withdraw_semantic_link BEFORE UPDATE ON crossclause.semantic_link
  FOR EACH ROW EXECUTE FUNCTION crossclause.withdraw_semantic_link();

GRANT SELECT ON crossclause.semantic_link TO crossclause_app;
GRANT INSERT (organisation_id, id, project_id, contract_id, clause_id, revision,
  target_project_id, target_contract_id, target_clause_id, target_revision, decision, dismissal)
  ON crossclause.semantic_link TO crossclause_app;
GRANT UPDATE (removed_at) ON crossclause.semantic_link TO crossclause_app;

-- Project maps and impact previews must agree about live endpoints.
-- Evaluate all three sets of row policies as the caller.
CREATE VIEW crossclause.current_semantic_link WITH (security_invoker = true) AS
  SELECT l.organisation_id, l.id, l.project_id, l.contract_id, l.clause_id,
    l.target_project_id, l.target_contract_id, l.target_clause_id,
    (a.draft -> 'clauses' -> l.clause_id IS DISTINCT FROM a0.draft -> 'clauses' -> l.clause_id OR
     b.draft -> 'clauses' -> l.target_clause_id IS DISTINCT FROM b0.draft -> 'clauses' -> l.target_clause_id) AS changed
  FROM crossclause.semantic_link l
  JOIN crossclause.contract s USING (organisation_id, project_id, contract_id)
  JOIN crossclause.contract t ON (t.organisation_id, t.project_id, t.contract_id) =
    (l.organisation_id, l.target_project_id, l.target_contract_id)
  JOIN crossclause.contract_revision a ON (a.organisation_id, a.project_id, a.contract_id, a.revision) =
    (s.organisation_id, s.project_id, s.contract_id, s.head_revision)
  JOIN crossclause.contract_revision b ON (b.organisation_id, b.project_id, b.contract_id, b.revision) =
    (t.organisation_id, t.project_id, t.contract_id, t.head_revision)
  JOIN crossclause.contract_revision a0 ON (a0.organisation_id, a0.project_id, a0.contract_id, a0.revision) =
    (s.organisation_id, s.project_id, s.contract_id, l.revision)
  JOIN crossclause.contract_revision b0 ON (b0.organisation_id, b0.project_id, b0.contract_id, b0.revision) =
    (t.organisation_id, t.project_id, t.contract_id, l.target_revision)
  WHERE l.decision = 'confirmed' AND l.removed_at IS NULL
    AND a.draft -> 'clauses' ? l.clause_id AND b.draft -> 'clauses' ? l.target_clause_id;
GRANT SELECT ON crossclause.current_semantic_link TO crossclause_app;

\set project_purge_schema crossclause
\ir ../purge-project-data.sql
\unset project_purge_schema
