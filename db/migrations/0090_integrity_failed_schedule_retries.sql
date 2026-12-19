-- SPDX-License-Identifier: AGPL-3.0-only
CREATE FUNCTION crossclause.integrity_retry_scope(run_status text, recorded_checks integer, recorded_links uuid[], recorded_result jsonb)
  RETURNS TABLE (checks integer, schedule_links uuid[])
  LANGUAGE sql IMMUTABLE PARALLEL SAFE
  SET search_path = pg_catalog
AS $retry$
  SELECT recorded_checks, recorded_links
  WHERE run_status = 'failed'
  UNION ALL
  SELECT 0, failed.links
  FROM (
    SELECT ARRAY(
      SELECT selected.id
      FROM unnest(recorded_links) AS selected(id)
      WHERE EXISTS (
        SELECT FROM jsonb_array_elements(
          CASE WHEN jsonb_typeof(recorded_result->'schedules') = 'array' THEN recorded_result->'schedules' ELSE '[]'::jsonb END
        ) AS outcome(item)
        WHERE outcome.item->>'linkId' = selected.id::text AND outcome.item->>'status' = 'failed'
      )
      ORDER BY selected.id
    ) AS links
  ) AS failed
  WHERE run_status = 'completed' AND cardinality(failed.links) > 0
$retry$;

REVOKE ALL ON FUNCTION crossclause.integrity_retry_scope(text, integer, uuid[], jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION crossclause.integrity_retry_scope(text, integer, uuid[], jsonb) TO crossclause_app;

ALTER POLICY integrity_run_retry_matches_source ON crossclause.integrity_run WITH CHECK (
  retry_of IS NULL OR EXISTS (
    SELECT FROM crossclause.integrity_run AS source
    CROSS JOIN LATERAL crossclause.integrity_retry_scope(source.status, source.checks, source.schedule_links, source.result) AS retry
    WHERE (source.organisation_id, source.project_id, source.contract_id, source.snapshot_id, source.run_id,
           source.revision, source.rules_version, source.executor_version, retry.checks, retry.schedule_links)
      = (integrity_run.organisation_id, integrity_run.project_id, integrity_run.contract_id,
         integrity_run.snapshot_id, integrity_run.retry_of, integrity_run.revision,
         integrity_run.rules_version, integrity_run.executor_version, integrity_run.checks, integrity_run.schedule_links)
  )
);
