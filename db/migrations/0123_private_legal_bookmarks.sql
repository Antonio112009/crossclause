-- SPDX-License-Identifier: AGPL-3.0-only
CREATE TABLE crossclause.contract_legal_bookmark (
  organisation_id uuid NOT NULL,
  project_id uuid NOT NULL,
  contract_id uuid NOT NULL,
  actor_id uuid NOT NULL DEFAULT nullif(current_setting('crossclause.actor_id', true), '')::uuid,
  bookmark_id uuid NOT NULL DEFAULT gen_random_uuid(),
  saved_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  -- A free slot can be reused after removal. A stale removal still targets the original UUID.
  slot smallint NOT NULL CHECK (slot BETWEEN 1 AND 100),
  url text NOT NULL CHECK (octet_length(url) <= 1000
    AND url COLLATE "C" ~ '^https://(www[.]legislation[.]gov[.]uk|caselaw[.]nationalarchives[.]gov[.]uk)/[!-~]*$'
    AND position(chr(92) IN url) = 0 AND url !~* '%(0[0-9a-f]|1[0-9a-f]|7f|5c)'
    AND split_part(split_part(substr(url, 9), '?', 1), '#', 1) !~* '(/|%2f)(/|%2f)'),
  title text NOT NULL CHECK (char_length(title) <= 140 AND btrim(title) <> '' AND title !~ '[[:cntrl:]]'),
  note text NOT NULL CHECK (char_length(note) <= 400 AND note !~ '[[:cntrl:]]'),
  PRIMARY KEY (organisation_id, project_id, contract_id, actor_id, bookmark_id),
  UNIQUE (organisation_id, project_id, contract_id, actor_id, url),
  UNIQUE (organisation_id, project_id, contract_id, actor_id, slot),
  FOREIGN KEY (organisation_id, project_id, contract_id) REFERENCES crossclause.contract,
  FOREIGN KEY (organisation_id, actor_id) REFERENCES crossclause.membership
);

ALTER TABLE crossclause.contract_legal_bookmark ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.contract_legal_bookmark FORCE ROW LEVEL SECURITY;

CREATE POLICY legal_bookmark_private_read ON crossclause.contract_legal_bookmark FOR SELECT TO crossclause_app
  USING (
    organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
    AND actor_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
    AND crossclause.has_project_editor_grant(organisation_id, project_id)
  );
CREATE POLICY legal_bookmark_private_add ON crossclause.contract_legal_bookmark FOR INSERT TO crossclause_app
  WITH CHECK (
    organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
    AND actor_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
    AND crossclause.can_edit_project(organisation_id, project_id)
  );
CREATE POLICY legal_bookmark_private_remove ON crossclause.contract_legal_bookmark FOR DELETE TO crossclause_app
  USING (
    organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
    AND actor_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
    AND crossclause.can_edit_project(organisation_id, project_id)
  );

GRANT SELECT, DELETE ON crossclause.contract_legal_bookmark TO crossclause_app;
GRANT INSERT (organisation_id, project_id, contract_id, slot, url, title, note)
  ON crossclause.contract_legal_bookmark TO crossclause_app;

\set project_purge_schema crossclause
\ir ../purge-project-data.sql
\unset project_purge_schema
