-- SPDX-License-Identifier: AGPL-3.0-only
CREATE TABLE crossclause.snapshot_review_request (
  organisation_id uuid NOT NULL,
  project_id uuid NOT NULL,
  contract_id uuid NOT NULL,
  revision integer NOT NULL CHECK (revision > 0),
  snapshot_id uuid NOT NULL,
  author_id uuid NOT NULL,
  author_name text NOT NULL CHECK (char_length(btrim(author_name)) BETWEEN 1 AND 160),
  submitted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organisation_id, project_id, contract_id, revision),
  FOREIGN KEY (organisation_id, project_id, contract_id, revision) REFERENCES crossclause.contract_revision,
  FOREIGN KEY (organisation_id, project_id, contract_id, snapshot_id) REFERENCES crossclause.contract_snapshot,
  FOREIGN KEY (organisation_id, author_id) REFERENCES crossclause.membership
);

ALTER TABLE crossclause.snapshot_review_request ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.snapshot_review_request FORCE ROW LEVEL SECURITY;

CREATE POLICY snapshot_review_read_colleague ON crossclause.snapshot_review_request FOR SELECT TO crossclause_app
  USING (EXISTS (
    SELECT FROM crossclause.membership AS colleague
    WHERE colleague.organisation_id = snapshot_review_request.organisation_id
      AND colleague.account_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
      AND colleague.permission_role IN ('owner', 'editor', 'reviewer') AND colleague.revoked_at IS NULL
  ) AND EXISTS (
    SELECT FROM crossclause.contract_snapshot AS snapshot
    WHERE (snapshot.organisation_id, snapshot.project_id, snapshot.contract_id, snapshot.snapshot_id) =
      (snapshot_review_request.organisation_id, snapshot_review_request.project_id,
       snapshot_review_request.contract_id, snapshot_review_request.snapshot_id)
  ));

CREATE POLICY snapshot_review_submit_editor ON crossclause.snapshot_review_request FOR INSERT TO crossclause_app
  WITH CHECK (
    author_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
    AND author_name = (SELECT actor.display_name FROM crossclause.account AS actor WHERE actor.account_id = snapshot_review_request.author_id)
    AND crossclause.can_edit_project(organisation_id, project_id)
    AND EXISTS (
      SELECT FROM crossclause.contract_snapshot AS snapshot
      WHERE (snapshot.organisation_id, snapshot.project_id, snapshot.contract_id, snapshot.snapshot_id, snapshot.revision) =
        (snapshot_review_request.organisation_id, snapshot_review_request.project_id,
         snapshot_review_request.contract_id, snapshot_review_request.snapshot_id, snapshot_review_request.revision)
    )
  );

GRANT SELECT ON crossclause.snapshot_review_request TO crossclause_app;
GRANT INSERT (organisation_id, project_id, contract_id, revision, snapshot_id, author_id, author_name)
  ON crossclause.snapshot_review_request TO crossclause_app;
