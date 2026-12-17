-- SPDX-License-Identifier: AGPL-3.0-only
CREATE TABLE crossclause.contract_clause_search (
  organisation_id uuid NOT NULL,
  project_id uuid NOT NULL,
  contract_id uuid NOT NULL,
  revision integer NOT NULL,
  clause_id text NOT NULL,
  title text NOT NULL,
  body text,
  title_fts tsvector GENERATED ALWAYS AS (to_tsvector('pg_catalog.simple', title)) STORED,
  body_fts tsvector GENERATED ALWAYS AS (to_tsvector('pg_catalog.simple', body)) STORED,
  PRIMARY KEY (organisation_id, project_id, contract_id, revision, clause_id),
  FOREIGN KEY (organisation_id, project_id, contract_id, revision)
    REFERENCES crossclause.contract_revision ON DELETE CASCADE
);

CREATE INDEX contract_clause_search_title_fts ON crossclause.contract_clause_search USING gin (title_fts);
CREATE INDEX contract_clause_search_body_fts ON crossclause.contract_clause_search USING gin (body_fts);

ALTER TABLE crossclause.contract_clause_search ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.contract_clause_search FORCE ROW LEVEL SECURITY;

CREATE POLICY clause_index_read_current_project ON crossclause.contract_clause_search FOR SELECT TO crossclause_app
  USING (
    organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
    AND EXISTS (
      SELECT FROM crossclause.contract AS contract
      WHERE (contract.organisation_id, contract.project_id, contract.contract_id, contract.head_revision)
        = (contract_clause_search.organisation_id, contract_clause_search.project_id,
           contract_clause_search.contract_id, contract_clause_search.revision)
    )
  );

CREATE POLICY clause_index_maintenance ON crossclause.contract_clause_search TO crossclause_migrator
  USING (true) WITH CHECK (true);

GRANT SELECT ON crossclause.contract_clause_search TO crossclause_app;

CREATE FUNCTION crossclause.index_clause_content(
  target_organisation uuid, target_project uuid, target_contract uuid, target_revision integer, document jsonb
) RETURNS void
  LANGUAGE sql
  SET search_path = pg_catalog
AS $index$
  INSERT INTO crossclause.contract_clause_search
    (organisation_id, project_id, contract_id, revision, clause_id, title, body)
  SELECT target_organisation, target_project, target_contract, target_revision, clause.id,
    COALESCE(clause.document #>> '{attrs,title}', CASE clause.id
      WHEN 'definitions' THEN 'Definitions'
      WHEN 'services' THEN 'Scope of services'
      WHEN 'acceptance' THEN 'Delivery and acceptance'
      WHEN 'payment' THEN 'Fees and payment'
      WHEN 'confidentiality' THEN 'Confidentiality'
      WHEN 'termination' THEN 'Term and termination'
    END, 'Clause'), passage.body
  FROM jsonb_each(document -> 'clauses') AS clause(id, document)
  CROSS JOIN LATERAL (
    WITH RECURSIVE blocks(document, path) AS (
      SELECT block.document, ARRAY[block.position]
      FROM jsonb_array_elements(clause.document -> 'content') WITH ORDINALITY AS block(document, position)
      UNION ALL
      SELECT child.document, parent.path || child.position
      FROM blocks AS parent CROSS JOIN LATERAL jsonb_array_elements(
        CASE WHEN parent.document ->> 'type' IN (
          'orderedList', 'bulletList', 'listItem', 'table', 'tableRow', 'tableHeader', 'tableCell'
        ) THEN parent.document -> 'content' END
      ) WITH ORDINALITY AS child(document, position)
    )
    SELECT string_agg(block.body, ' ' ORDER BY paragraph.path) AS body
    FROM blocks AS paragraph
    CROSS JOIN LATERAL (
      SELECT string_agg(CASE inline.node ->> 'type' WHEN 'text' THEN inline.node ->> 'text'
          WHEN 'footnote' THEN ' ' || (inline.node #>> '{attrs,text}') || ' '
          WHEN 'textVariable' THEN inline.node #>> '{attrs,value}' ELSE ' ' END,
        '' ORDER BY inline.position) AS body
      FROM jsonb_array_elements(paragraph.document -> 'content') WITH ORDINALITY AS inline(node, position)
    ) AS block
    WHERE paragraph.document ->> 'type' = 'paragraph'
  ) AS passage
  ON CONFLICT DO NOTHING
$index$;

REVOKE ALL ON FUNCTION crossclause.index_clause_content(uuid, uuid, uuid, integer, jsonb) FROM PUBLIC;

-- Keep head changes serialised until the backfill and its maintenance triggers commit.
LOCK TABLE crossclause.contract, crossclause.contract_revision IN SHARE ROW EXCLUSIVE MODE;

-- Read established heads only while this transaction builds the derived index.
CREATE POLICY clause_index_backfill_contract ON crossclause.contract FOR SELECT TO crossclause_migrator USING (true);
CREATE POLICY clause_index_backfill_revision ON crossclause.contract_revision FOR SELECT TO crossclause_migrator USING (true);

DO $backfill$
DECLARE head record;
BEGIN
  FOR head IN
    SELECT r.organisation_id, r.project_id, r.contract_id, r.revision, r.draft
    FROM crossclause.contract AS c JOIN crossclause.contract_revision AS r
      ON (r.organisation_id, r.project_id, r.contract_id, r.revision) =
        (c.organisation_id, c.project_id, c.contract_id, c.head_revision)
  LOOP
    PERFORM crossclause.index_clause_content(head.organisation_id, head.project_id, head.contract_id, head.revision, head.draft);
  END LOOP;
END
$backfill$;

DROP POLICY clause_index_backfill_revision ON crossclause.contract_revision;
DROP POLICY clause_index_backfill_contract ON crossclause.contract;

CREATE FUNCTION crossclause.index_new_revision()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = pg_catalog
AS $trigger$
BEGIN
  PERFORM crossclause.index_clause_content(NEW.organisation_id, NEW.project_id, NEW.contract_id, NEW.revision, NEW.draft);
  RETURN NEW;
END
$trigger$;

CREATE FUNCTION crossclause.prune_old_clause_index()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = pg_catalog
AS $trigger$
BEGIN
  DELETE FROM crossclause.contract_clause_search
  WHERE (organisation_id, project_id, contract_id) = (NEW.organisation_id, NEW.project_id, NEW.contract_id)
    AND revision < NEW.head_revision;
  RETURN NEW;
END
$trigger$;

REVOKE ALL ON FUNCTION crossclause.index_new_revision(), crossclause.prune_old_clause_index() FROM PUBLIC;

CREATE TRIGGER revision_index_clauses
  AFTER INSERT ON crossclause.contract_revision FOR EACH ROW EXECUTE FUNCTION crossclause.index_new_revision();

CREATE TRIGGER contract_prune_index
  AFTER UPDATE OF head_revision ON crossclause.contract
  FOR EACH ROW WHEN (OLD.head_revision IS DISTINCT FROM NEW.head_revision) EXECUTE FUNCTION crossclause.prune_old_clause_index();
