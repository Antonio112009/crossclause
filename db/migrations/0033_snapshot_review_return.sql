-- SPDX-License-Identifier: AGPL-3.0-only
CREATE TABLE crossclause.snapshot_review_return (
  organisation_id uuid NOT NULL,
  project_id uuid NOT NULL,
  contract_id uuid NOT NULL,
  revision integer NOT NULL CHECK (revision > 0),
  author_id uuid NOT NULL,
  author_name text NOT NULL CHECK (char_length(btrim(author_name)) BETWEEN 1 AND 160),
  reason text NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 1 AND 10000),
  returned_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organisation_id, project_id, contract_id, revision),
  FOREIGN KEY (organisation_id, project_id, contract_id, revision) REFERENCES crossclause.snapshot_review_request,
  FOREIGN KEY (organisation_id, author_id) REFERENCES crossclause.membership
);

ALTER TABLE crossclause.snapshot_review_return ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.snapshot_review_return FORCE ROW LEVEL SECURITY;

CREATE POLICY snapshot_review_return_read_colleague ON crossclause.snapshot_review_return FOR SELECT TO crossclause_app
  USING (EXISTS (
    SELECT FROM crossclause.snapshot_review_request AS request
    WHERE (request.organisation_id, request.project_id, request.contract_id, request.revision) =
      (snapshot_review_return.organisation_id, snapshot_review_return.project_id, snapshot_review_return.contract_id,
       snapshot_review_return.revision)
  ));

CREATE POLICY snapshot_review_return_reviewer ON crossclause.snapshot_review_return FOR INSERT TO crossclause_app
  WITH CHECK (
    author_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
    AND author_name = (SELECT actor.display_name FROM crossclause.account AS actor WHERE actor.account_id = snapshot_review_return.author_id)
    AND crossclause.project_is_active(organisation_id, project_id)
    AND crossclause.can_discuss_contract(organisation_id, project_id, contract_id)
    AND EXISTS (
      SELECT FROM crossclause.membership AS reviewer
      WHERE reviewer.organisation_id = snapshot_review_return.organisation_id
        AND reviewer.account_id = snapshot_review_return.author_id
        AND reviewer.permission_role IN ('owner', 'reviewer') AND reviewer.revoked_at IS NULL
    )
  );

GRANT SELECT ON crossclause.snapshot_review_return TO crossclause_app;
GRANT INSERT (organisation_id, project_id, contract_id, revision, author_id, author_name, reason)
  ON crossclause.snapshot_review_return TO crossclause_app;
