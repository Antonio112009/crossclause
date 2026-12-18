-- SPDX-License-Identifier: AGPL-3.0-only
CREATE OR REPLACE VIEW crossclause.integrity_run_notification
  WITH (security_invoker = true, security_barrier = true) AS
WITH visible_runs AS (
  SELECT organisation_id, project_id, contract_id, snapshot_id, run_id, requester_id, updated_at, status,
    COALESCE(jsonb_array_length(jsonb_path_query_array(result, '$.findings[*] ? (@.severity == "action")')), 0) AS action_count
  FROM crossclause.integrity_run
  WHERE organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
    AND requester_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
    AND status IN ('completed', 'failed')
)
SELECT organisation_id, project_id, contract_id, snapshot_id, run_id, requester_id AS recipient_id,
  updated_at AS occurred_at,
  CASE WHEN status = 'failed' THEN 'check-failed'
    WHEN action_count > 0 THEN 'check-action-required'
    ELSE 'check-completed' END AS event_type,
  action_count
FROM visible_runs;
