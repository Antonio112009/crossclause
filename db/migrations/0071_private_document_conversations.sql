-- SPDX-License-Identifier: AGPL-3.0-only
CREATE TABLE crossclause.document_conversation (
  organisation_id uuid NOT NULL,
  project_id uuid NOT NULL,
  contract_id uuid NOT NULL,
  actor_id uuid NOT NULL DEFAULT nullif(current_setting('crossclause.actor_id', true), '')::uuid,
  conversation_id uuid NOT NULL,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 100),
  is_default boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organisation_id, project_id, contract_id, actor_id, conversation_id),
  FOREIGN KEY (organisation_id, project_id, contract_id) REFERENCES crossclause.contract,
  FOREIGN KEY (organisation_id, actor_id) REFERENCES crossclause.membership
);

CREATE UNIQUE INDEX one_default_document_conversation
  ON crossclause.document_conversation (organisation_id, project_id, contract_id, actor_id)
  WHERE is_default;

CREATE TABLE crossclause.document_conversation_turn (
  organisation_id uuid NOT NULL,
  project_id uuid NOT NULL,
  contract_id uuid NOT NULL,
  actor_id uuid NOT NULL DEFAULT nullif(current_setting('crossclause.actor_id', true), '')::uuid,
  conversation_id uuid NOT NULL,
  request_id uuid NOT NULL,
  position bigint GENERATED ALWAYS AS IDENTITY,
  revision integer NOT NULL,
  clause text,
  question text NOT NULL CHECK (char_length(btrim(question)) BETWEEN 1 AND 6000),
  answer text NOT NULL CHECK (char_length(btrim(answer)) BETWEEN 1 AND 4000),
  passages jsonb NOT NULL CHECK (jsonb_typeof(passages) = 'array' AND octet_length(passages::text) <= 8192),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organisation_id, project_id, contract_id, actor_id, conversation_id, request_id),
  FOREIGN KEY (organisation_id, project_id, contract_id, actor_id, conversation_id) REFERENCES crossclause.document_conversation,
  FOREIGN KEY (organisation_id, project_id, contract_id, revision) REFERENCES crossclause.contract_revision
);

ALTER TABLE crossclause.document_conversation ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.document_conversation FORCE ROW LEVEL SECURITY;
ALTER TABLE crossclause.document_conversation_turn ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.document_conversation_turn FORCE ROW LEVEL SECURITY;

CREATE POLICY document_conversation_private_read ON crossclause.document_conversation FOR SELECT TO crossclause_app
  USING (
    organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
    AND actor_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
    AND crossclause.has_project_editor_grant(organisation_id, project_id)
  );
CREATE POLICY document_conversation_private_create ON crossclause.document_conversation FOR INSERT TO crossclause_app
  WITH CHECK (
    organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
    AND actor_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
    AND crossclause.can_edit_project(organisation_id, project_id)
  );

CREATE POLICY document_conversation_turn_private_read ON crossclause.document_conversation_turn FOR SELECT TO crossclause_app
  USING (
    organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
    AND actor_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
    AND crossclause.has_project_editor_grant(organisation_id, project_id)
  );
CREATE POLICY document_conversation_turn_private_append ON crossclause.document_conversation_turn FOR INSERT TO crossclause_app
  WITH CHECK (
    organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
    AND actor_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
    AND crossclause.can_edit_project(organisation_id, project_id)
  );

GRANT SELECT ON crossclause.document_conversation, crossclause.document_conversation_turn TO crossclause_app;
GRANT INSERT (organisation_id, project_id, contract_id, conversation_id, name, is_default)
  ON crossclause.document_conversation TO crossclause_app;
GRANT INSERT (organisation_id, project_id, contract_id, conversation_id, request_id, revision, clause, question, answer, passages)
  ON crossclause.document_conversation_turn TO crossclause_app;
