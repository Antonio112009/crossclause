-- SPDX-License-Identifier: AGPL-3.0-only
CREATE TABLE crossclause.clause_note_activity (
  organisation_id uuid NOT NULL,
  project_id uuid NOT NULL,
  contract_id uuid NOT NULL,
  note_id uuid NOT NULL,
  activity_id uuid NOT NULL,
  position integer NOT NULL CHECK (position > 0),
  kind text NOT NULL CHECK (kind IN ('reply', 'resolve', 'reopen')),
  body text,
  applied boolean NOT NULL,
  author_id uuid NOT NULL,
  author_name text NOT NULL CHECK (char_length(btrim(author_name)) BETWEEN 1 AND 160),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (
    (kind = 'reply' AND applied AND body IS NOT NULL AND char_length(btrim(body)) BETWEEN 1 AND 10000)
    OR (kind IN ('resolve', 'reopen') AND body IS NULL)
  ),
  PRIMARY KEY (organisation_id, project_id, contract_id, note_id, activity_id),
  UNIQUE (organisation_id, project_id, contract_id, note_id, position),
  FOREIGN KEY (organisation_id, project_id, contract_id, note_id) REFERENCES crossclause.clause_note,
  FOREIGN KEY (organisation_id, author_id) REFERENCES crossclause.membership
);

ALTER TABLE crossclause.clause_note_activity ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.clause_note_activity FORCE ROW LEVEL SECURITY;

CREATE POLICY note_activity_read_project_collaborator ON crossclause.clause_note_activity FOR SELECT TO crossclause_app
  USING (crossclause.can_discuss_contract(organisation_id, project_id, contract_id));

CREATE POLICY note_activity_create_project_collaborator ON crossclause.clause_note_activity FOR INSERT TO crossclause_app
  WITH CHECK (
    crossclause.can_discuss_contract(organisation_id, project_id, contract_id)
    AND author_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
    AND author_name = (SELECT actor.display_name FROM crossclause.account AS actor WHERE actor.account_id = clause_note_activity.author_id)
    AND EXISTS (
      SELECT FROM crossclause.clause_note AS note
      WHERE (note.organisation_id, note.project_id, note.contract_id, note.note_id)
        = (clause_note_activity.organisation_id, clause_note_activity.project_id, clause_note_activity.contract_id, clause_note_activity.note_id)
    )
  );

GRANT SELECT ON crossclause.clause_note_activity TO crossclause_app;
GRANT INSERT (organisation_id, project_id, contract_id, note_id, activity_id, position, kind, body, applied, author_id, author_name)
  ON crossclause.clause_note_activity TO crossclause_app;
