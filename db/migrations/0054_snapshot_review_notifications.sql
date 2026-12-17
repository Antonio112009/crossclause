-- SPDX-License-Identifier: AGPL-3.0-only
CREATE VIEW crossclause.snapshot_review_notification
  WITH (security_invoker = true, security_barrier = true) AS
SELECT request.organisation_id, request.project_id, request.contract_id, request.revision, request.snapshot_id,
  recipient.account_id AS recipient_id, request.author_name AS author, request.submitted_at AS occurred_at,
  'review-request'::text AS event_type
FROM crossclause.snapshot_review_request AS request
JOIN crossclause.membership AS recipient ON recipient.organisation_id = request.organisation_id
WHERE request.organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
  AND recipient.account_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
  AND recipient.permission_role IN ('owner', 'reviewer') AND recipient.revoked_at IS NULL
  AND request.author_id <> recipient.account_id
  AND crossclause.project_is_active(request.organisation_id, request.project_id)
  AND crossclause.can_discuss_contract(request.organisation_id, request.project_id, request.contract_id)
  AND NOT EXISTS (
    SELECT FROM crossclause.snapshot_review_return AS decision
    WHERE (decision.organisation_id, decision.project_id, decision.contract_id, decision.revision)
      = (request.organisation_id, request.project_id, request.contract_id, request.revision)
  );

GRANT SELECT ON crossclause.snapshot_review_notification TO crossclause_app;

CREATE TABLE crossclause.snapshot_review_receipt (
  organisation_id uuid NOT NULL,
  project_id uuid NOT NULL,
  contract_id uuid NOT NULL,
  revision integer NOT NULL,
  recipient_id uuid NOT NULL,
  read_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organisation_id, project_id, contract_id, revision, recipient_id),
  FOREIGN KEY (organisation_id, project_id, contract_id, revision) REFERENCES crossclause.snapshot_review_request,
  FOREIGN KEY (organisation_id, recipient_id) REFERENCES crossclause.membership
);

ALTER TABLE crossclause.snapshot_review_receipt ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.snapshot_review_receipt FORCE ROW LEVEL SECURITY;

CREATE POLICY snapshot_review_receipt_recipient ON crossclause.snapshot_review_receipt FOR ALL TO crossclause_app
  USING (EXISTS (
    SELECT FROM crossclause.snapshot_review_notification AS visible
    WHERE (visible.organisation_id, visible.project_id, visible.contract_id, visible.revision, visible.recipient_id)
      = (snapshot_review_receipt.organisation_id, snapshot_review_receipt.project_id, snapshot_review_receipt.contract_id,
         snapshot_review_receipt.revision, snapshot_review_receipt.recipient_id)
  ));

GRANT SELECT, DELETE ON crossclause.snapshot_review_receipt TO crossclause_app;
GRANT INSERT (organisation_id, project_id, contract_id, revision, recipient_id)
  ON crossclause.snapshot_review_receipt TO crossclause_app;
