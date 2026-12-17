-- SPDX-License-Identifier: AGPL-3.0-only
CREATE INDEX integrity_run_requester_inbox
  ON crossclause.integrity_run (organisation_id, requester_id, updated_at DESC)
  WHERE status IN ('completed', 'failed');

CREATE VIEW crossclause.integrity_run_notification
  WITH (security_invoker = true, security_barrier = true) AS
SELECT organisation_id, project_id, contract_id, snapshot_id, run_id, requester_id AS recipient_id,
  updated_at AS occurred_at, CASE WHEN status = 'completed' THEN 'check-completed' ELSE 'check-failed' END AS event_type
FROM crossclause.integrity_run
WHERE organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
  AND requester_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
  AND status IN ('completed', 'failed');

GRANT SELECT ON crossclause.integrity_run_notification TO crossclause_app;

CREATE TABLE crossclause.integrity_run_receipt (
  organisation_id uuid NOT NULL,
  project_id uuid NOT NULL,
  contract_id uuid NOT NULL,
  run_id uuid NOT NULL,
  recipient_id uuid NOT NULL,
  read_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organisation_id, project_id, contract_id, run_id, recipient_id),
  FOREIGN KEY (organisation_id, project_id, contract_id, run_id) REFERENCES crossclause.integrity_run,
  FOREIGN KEY (organisation_id, recipient_id) REFERENCES crossclause.membership
);

ALTER TABLE crossclause.integrity_run_receipt ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.integrity_run_receipt FORCE ROW LEVEL SECURITY;

CREATE POLICY integrity_run_receipt_recipient ON crossclause.integrity_run_receipt FOR ALL TO crossclause_app
  USING (EXISTS (
    SELECT FROM crossclause.integrity_run_notification AS visible
    WHERE (visible.organisation_id, visible.project_id, visible.contract_id, visible.run_id, visible.recipient_id)
      = (integrity_run_receipt.organisation_id, integrity_run_receipt.project_id, integrity_run_receipt.contract_id,
         integrity_run_receipt.run_id, integrity_run_receipt.recipient_id)
  ))
  WITH CHECK (EXISTS (
    SELECT FROM crossclause.integrity_run_notification AS visible
    WHERE (visible.organisation_id, visible.project_id, visible.contract_id, visible.run_id, visible.recipient_id)
      = (integrity_run_receipt.organisation_id, integrity_run_receipt.project_id, integrity_run_receipt.contract_id,
         integrity_run_receipt.run_id, integrity_run_receipt.recipient_id)
  ));

GRANT SELECT, DELETE ON crossclause.integrity_run_receipt TO crossclause_app;
GRANT INSERT (organisation_id, project_id, contract_id, run_id, recipient_id)
  ON crossclause.integrity_run_receipt TO crossclause_app;
