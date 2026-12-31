-- SPDX-License-Identifier: AGPL-3.0-only
CREATE INDEX ai_budget_by_author_contract ON crossclause.ai_budget_reservation
  (organisation_id, actor_id, project_id, contract_id, contract_created_at)
  WHERE contract_id IS NOT NULL;

-- The definer needs the creation time to distinguish a live agreement from
-- a deleted one whose ID was reused. Do not give it access to any revisions.
CREATE POLICY task_cost_contract_read ON crossclause.contract FOR SELECT TO crossclause_migrator
  USING (
    organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
    AND EXISTS (
      SELECT FROM crossclause.ai_budget_reservation AS r
      JOIN crossclause.project AS p USING (organisation_id, project_id)
      JOIN crossclause.membership AS m ON (m.organisation_id, m.account_id) = (r.organisation_id, r.actor_id)
      WHERE (r.organisation_id, r.project_id, r.contract_id, r.contract_created_at) =
        (contract.organisation_id, contract.project_id, contract.contract_id, contract.created_at)
        AND r.actor_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
        AND p.archived_at IS NULL AND m.revoked_at IS NULL
        AND (m.permission_role = 'owner' OR (m.permission_role = 'editor' AND EXISTS (
          SELECT FROM crossclause.project_grant AS g
          WHERE (g.organisation_id, g.project_id, g.account_id) = (r.organisation_id, r.project_id, r.actor_id)
            AND g.revoked_at IS NULL
        )))
    )
  );

-- Organisation spending stays owner-only. Withdrawing AI permission stops
-- new dispatches but retains the author's receipts for a live agreement.
CREATE FUNCTION crossclause.my_contract_calls()
RETURNS TABLE (project_id uuid, contract_id uuid, request_id uuid, reserved_at timestamptz,
  purpose text, requested_model text, provider_label text, max_pence integer, actual_pence integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $calls$
  SELECT r.project_id, r.contract_id, r.request_id, r.reserved_at,
    r.purpose, r.requested_model, r.provider_label, r.max_pence, r.actual_pence
  FROM crossclause.ai_budget_reservation AS r
  JOIN crossclause.ai_policy_version AS v
    ON (v.organisation_id, v.version) = (r.organisation_id, r.policy_version)
  JOIN crossclause.project AS p ON (p.organisation_id, p.project_id) = (r.organisation_id, r.project_id)
    AND p.created_at = v.project_created_at[array_position(v.project_ids, r.project_id)]
  JOIN crossclause.contract AS c ON (c.organisation_id, c.project_id, c.contract_id, c.created_at) =
    (r.organisation_id, r.project_id, r.contract_id, r.contract_created_at)
  WHERE r.organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
    AND r.actor_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
$calls$;

REVOKE ALL ON FUNCTION crossclause.my_contract_calls() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION crossclause.my_contract_calls() TO crossclause_app;
