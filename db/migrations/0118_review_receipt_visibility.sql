-- SPDX-License-Identifier: AGPL-3.0-only
-- Receipts still follow the review notifications their reader can see. A function with its own search path is planned
-- separately, so an inbox query no longer expands the review, snapshot and revision policies several times.
-- It returns every visible key at once, which lets one call serve all receipts in a statement.
CREATE FUNCTION crossclause.visible_review_notifications()
  RETURNS TABLE (organisation_id uuid, project_id uuid, contract_id uuid, revision integer, recipient_id uuid)
  LANGUAGE sql
  STABLE
  SET search_path = pg_catalog
AS $visible$
  SELECT visible.organisation_id, visible.project_id, visible.contract_id, visible.revision, visible.recipient_id
  FROM crossclause.snapshot_review_notification AS visible
$visible$;

REVOKE ALL ON FUNCTION crossclause.visible_review_notifications() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION crossclause.visible_review_notifications() TO crossclause_app;

ALTER POLICY snapshot_review_receipt_recipient ON crossclause.snapshot_review_receipt
  USING ((organisation_id, project_id, contract_id, revision, recipient_id) IN (
    SELECT visible.organisation_id, visible.project_id, visible.contract_id, visible.revision, visible.recipient_id
    FROM crossclause.visible_review_notifications() AS visible
  ));
