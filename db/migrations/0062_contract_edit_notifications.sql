-- SPDX-License-Identifier: AGPL-3.0-only
ALTER TABLE crossclause.contract_revision ADD COLUMN draft_edited boolean NOT NULL DEFAULT false;
GRANT INSERT (draft_edited) ON crossclause.contract_revision TO crossclause_app;

CREATE INDEX contract_by_creator ON crossclause.contract (organisation_id, created_by, project_id, contract_id);
CREATE INDEX contract_revision_draft_edits ON crossclause.contract_revision (organisation_id, project_id, contract_id, revision)
  WHERE draft_edited;

CREATE VIEW crossclause.contract_edit_notification
  WITH (security_invoker = true, security_barrier = true) AS
SELECT revision.organisation_id, revision.project_id, revision.contract_id, contract.created_by AS recipient_id,
  (array_agg(revision.request_id ORDER BY revision.revision))[1] AS event_id,
  (array_agg(revision.author_name ORDER BY revision.revision DESC))[1] AS author,
  (array_agg(revision.created_at ORDER BY revision.revision))[1] AS occurred_at,
  min(revision.revision) AS first_revision, max(revision.revision) AS latest_revision,
  count(*)::integer AS change_count, 'colleague-edit'::text AS event_type
FROM crossclause.contract AS contract
JOIN crossclause.contract_revision AS revision USING (organisation_id, project_id, contract_id)
WHERE contract.organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
  AND contract.created_by = nullif(current_setting('crossclause.actor_id', true), '')::uuid
  AND revision.created_by <> contract.created_by AND revision.draft_edited
GROUP BY revision.organisation_id, revision.project_id, revision.contract_id, contract.created_by, revision.created_by,
  date_bin('15 minutes', revision.created_at, '2000-01-01 00:00:00+00'::timestamptz);

GRANT SELECT ON crossclause.contract_edit_notification TO crossclause_app;

CREATE TABLE crossclause.contract_edit_receipt (
  organisation_id uuid NOT NULL,
  project_id uuid NOT NULL,
  contract_id uuid NOT NULL,
  event_id uuid NOT NULL,
  recipient_id uuid NOT NULL,
  read_through_revision integer NOT NULL CHECK (read_through_revision > 0),
  read_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organisation_id, project_id, contract_id, event_id, recipient_id),
  FOREIGN KEY (organisation_id, project_id, contract_id, event_id)
    REFERENCES crossclause.contract_revision (organisation_id, project_id, contract_id, request_id),
  FOREIGN KEY (organisation_id, recipient_id) REFERENCES crossclause.membership
);

ALTER TABLE crossclause.contract_edit_receipt ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.contract_edit_receipt FORCE ROW LEVEL SECURITY;

CREATE POLICY contract_edit_receipt_recipient ON crossclause.contract_edit_receipt FOR ALL TO crossclause_app
  USING (EXISTS (
    SELECT FROM crossclause.contract_edit_notification AS visible
    WHERE (visible.organisation_id, visible.project_id, visible.contract_id, visible.event_id, visible.recipient_id)
      = (contract_edit_receipt.organisation_id, contract_edit_receipt.project_id, contract_edit_receipt.contract_id,
         contract_edit_receipt.event_id, contract_edit_receipt.recipient_id)
      AND contract_edit_receipt.read_through_revision BETWEEN visible.first_revision AND visible.latest_revision
  ));

GRANT SELECT, DELETE ON crossclause.contract_edit_receipt TO crossclause_app;
GRANT INSERT (organisation_id, project_id, contract_id, event_id, recipient_id, read_through_revision),
  UPDATE (read_through_revision, read_at) ON crossclause.contract_edit_receipt TO crossclause_app;
