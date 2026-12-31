-- SPDX-License-Identifier: AGPL-3.0-only
-- A paid step may settle before its transcript entry exists. Reserve its
-- predecessor once, including across concurrent requests and worker restarts.
CREATE TABLE crossclause.review_continuation (
  organisation_id uuid NOT NULL,
  project_id uuid NOT NULL,
  contract_id uuid NOT NULL,
  actor_id uuid NOT NULL DEFAULT nullif(current_setting('crossclause.actor_id', true), '')::uuid,
  conversation_id uuid NOT NULL,
  request_id uuid NOT NULL,
  plan_id uuid NOT NULL,
  PRIMARY KEY (organisation_id, project_id, contract_id, actor_id, conversation_id, request_id),
  FOREIGN KEY (organisation_id, project_id, contract_id, actor_id, conversation_id, request_id)
    REFERENCES crossclause.document_conversation_turn ON DELETE CASCADE
);

ALTER TABLE crossclause.review_continuation ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.review_continuation FORCE ROW LEVEL SECURITY;

CREATE POLICY review_continuation_read ON crossclause.review_continuation FOR SELECT TO crossclause_app
  USING (
    organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
    AND actor_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
    AND crossclause.can_edit_project(organisation_id, project_id)
  );
CREATE POLICY review_continuation_create ON crossclause.review_continuation FOR INSERT TO crossclause_app
  WITH CHECK (
    organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
    AND actor_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
    AND crossclause.can_edit_project(organisation_id, project_id)
  );

GRANT SELECT ON crossclause.review_continuation TO crossclause_app;
GRANT INSERT (organisation_id, project_id, contract_id, conversation_id, request_id, plan_id)
  ON crossclause.review_continuation TO crossclause_app;

\set project_purge_schema crossclause
\ir ../purge-project-data.sql
\unset project_purge_schema
