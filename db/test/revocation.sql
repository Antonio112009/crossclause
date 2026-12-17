-- SPDX-License-Identifier: AGPL-3.0-only
BEGIN;
SET LOCAL crossclause.actor_id = '10000000-0000-4000-8000-000000000001';
SET LOCAL crossclause.organisation_id = '20000000-0000-4000-8000-000000000001';
DO $test$
BEGIN
  IF EXISTS (SELECT FROM crossclause.organisation) OR EXISTS (SELECT FROM crossclause.membership) THEN
    RAISE EXCEPTION 'ORG-004 a revoked membership must hide organisation rows';
  END IF;
END
$test$;
COMMIT;
