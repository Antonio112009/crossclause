-- SPDX-License-Identifier: AGPL-3.0-only
CREATE FUNCTION crossclause.can_discuss_contract(target_organisation uuid, target_project uuid, target_contract uuid)
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SET search_path = pg_catalog
AS $permission$
  SELECT EXISTS (
    SELECT FROM crossclause.contract AS c JOIN crossclause.membership AS member USING (organisation_id)
    WHERE c.organisation_id = target_organisation AND c.project_id = target_project AND c.contract_id = target_contract
      AND member.permission_role IN ('owner', 'editor', 'reviewer')
  )
$permission$;

REVOKE ALL ON FUNCTION crossclause.can_discuss_contract(uuid, uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION crossclause.can_discuss_contract(uuid, uuid, uuid) TO crossclause_app;

CREATE TABLE crossclause.clause_note (
  organisation_id uuid NOT NULL,
  project_id uuid NOT NULL,
  contract_id uuid NOT NULL,
  note_id uuid NOT NULL,
  anchor_revision integer NOT NULL,
  clause_id text NOT NULL,
  reason text NOT NULL CHECK (reason IN ('note', 'unresolved', 'investigate', 'client', 'partner', 'legal')),
  body text NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 10000),
  author_id uuid NOT NULL,
  author_name text NOT NULL CHECK (char_length(btrim(author_name)) BETWEEN 1 AND 160),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organisation_id, project_id, contract_id, note_id),
  FOREIGN KEY (organisation_id, project_id, contract_id, anchor_revision) REFERENCES crossclause.contract_revision,
  FOREIGN KEY (organisation_id, author_id) REFERENCES crossclause.membership
);

CREATE INDEX clause_note_chronology ON crossclause.clause_note (organisation_id, project_id, contract_id, created_at DESC, note_id);

ALTER TABLE crossclause.clause_note ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.clause_note FORCE ROW LEVEL SECURITY;

CREATE POLICY notes_read_project_collaborator ON crossclause.clause_note FOR SELECT TO crossclause_app
  USING (crossclause.can_discuss_contract(organisation_id, project_id, contract_id));

CREATE POLICY notes_create_project_collaborator ON crossclause.clause_note FOR INSERT TO crossclause_app
  WITH CHECK (
    crossclause.can_discuss_contract(organisation_id, project_id, contract_id)
    AND author_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
    AND author_name = (SELECT actor.display_name FROM crossclause.account AS actor WHERE actor.account_id = clause_note.author_id)
    AND EXISTS (
      SELECT FROM crossclause.contract_revision AS revision
      WHERE (revision.organisation_id, revision.project_id, revision.contract_id, revision.revision)
        = (clause_note.organisation_id, clause_note.project_id, clause_note.contract_id, clause_note.anchor_revision)
        AND (revision.draft -> 'clauses') ? clause_note.clause_id
    )
  );

GRANT SELECT ON crossclause.clause_note TO crossclause_app;
GRANT INSERT (organisation_id, project_id, contract_id, note_id, anchor_revision, clause_id, reason, body, author_id, author_name)
  ON crossclause.clause_note TO crossclause_app;
