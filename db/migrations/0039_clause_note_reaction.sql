-- SPDX-License-Identifier: AGPL-3.0-only
CREATE TABLE crossclause.clause_note_reaction (
  organisation_id uuid NOT NULL,
  project_id uuid NOT NULL,
  contract_id uuid NOT NULL,
  note_id uuid NOT NULL,
  author_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('useful', 'acknowledged')),
  author_name text NOT NULL CHECK (char_length(btrim(author_name)) BETWEEN 1 AND 160),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organisation_id, project_id, contract_id, note_id, author_id, kind),
  FOREIGN KEY (organisation_id, project_id, contract_id, note_id) REFERENCES crossclause.clause_note,
  FOREIGN KEY (organisation_id, author_id) REFERENCES crossclause.membership
);

ALTER TABLE crossclause.clause_note_reaction ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.clause_note_reaction FORCE ROW LEVEL SECURITY;

CREATE POLICY note_reaction_read_collaborator ON crossclause.clause_note_reaction FOR SELECT TO crossclause_app
  USING (crossclause.can_discuss_contract(organisation_id, project_id, contract_id));

CREATE POLICY note_reaction_add_own ON crossclause.clause_note_reaction FOR INSERT TO crossclause_app
  WITH CHECK (
    crossclause.can_discuss_contract(organisation_id, project_id, contract_id)
    AND crossclause.project_is_active(organisation_id, project_id)
    AND author_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
    AND author_name = (SELECT actor.display_name FROM crossclause.account AS actor
      WHERE actor.account_id = clause_note_reaction.author_id)
  );

CREATE POLICY note_reaction_remove_own ON crossclause.clause_note_reaction FOR DELETE TO crossclause_app
  USING (
    crossclause.can_discuss_contract(organisation_id, project_id, contract_id)
    AND crossclause.project_is_active(organisation_id, project_id)
    AND author_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
  );

GRANT SELECT, DELETE ON crossclause.clause_note_reaction TO crossclause_app;
GRANT INSERT (organisation_id, project_id, contract_id, note_id, author_id, kind, author_name)
  ON crossclause.clause_note_reaction TO crossclause_app;
