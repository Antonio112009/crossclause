// SPDX-License-Identifier: AGPL-3.0-only
import type { PoolClient } from "pg"
import type {
  LedgerResult, NegotiationLedger, PolicyInput, RoundRecord, RoundSummary, SavedRound,
} from "../lib/negotiation-history.ts"
import type { ContractScope } from "./contracts.ts"

const keys = ({ organisationId, projectId, contractId, actorId }: ContractScope) =>
  [organisationId, projectId, contractId, actorId]

const access = `
  FROM crossclause.contract c
  JOIN crossclause.membership m ON m.organisation_id = c.organisation_id AND m.account_id = $4
  WHERE (c.organisation_id, c.project_id, c.contract_id) = ($1, $2, $3)
    AND m.revoked_at IS NULL AND crossclause.can_edit_project($1, $2)
`

// Match the model reservation order. Policy changes and membership changes
// take the exclusive organisation lock. Round writers only exclude writers
// to the same agreement. Read the heads in a fresh statement after waiting.
async function lockLedger(client: PoolClient, scope: ContractScope, mode: "policy" | "round" | "read") {
  const lock = mode === "policy" ? "pg_advisory_xact_lock" : "pg_advisory_xact_lock_shared"
  await client.query(`SELECT ${lock}(hashtextextended('organisation-member-revocation:' || $1::uuid::text, 0))`,
    [scope.organisationId])
  const { rows: [row] } = await client.query<{ owner: boolean }>(`
    SELECT m.permission_role = 'owner' AS owner ${access}
    ${mode === "round" ? "FOR UPDATE OF c" : "FOR SHARE OF c"}
  `, keys(scope))
  return row
}

const heads = `
  coalesce((SELECT max(round_number) FROM crossclause.negotiation_round
    WHERE (organisation_id, project_id, contract_id) = ($1, $2, $3)), 0) AS latest,
  coalesce((SELECT max(version) FROM crossclause.negotiation_policy WHERE organisation_id = $1), 0) AS policy
`

export async function readLedgerVersions(client: PoolClient, scope: ContractScope, lock = false) {
  if (lock && !await lockLedger(client, scope, "read")) return null
  const { rows: [row] } = await client.query<Pick<NegotiationLedger, "latest" | "policy">>(
    `SELECT ${heads} ${access}`, keys(scope))
  return row ?? null
}

export async function readLedger(client: PoolClient, scope: ContractScope, lock = false): Promise<NegotiationLedger | null> {
  if (lock && !await lockLedger(client, scope, "read")) return null
  // Compare against the latest agreement and latest concession independently.
  // Preserve unmatched additions by round and ordinal. A subsequent offer
  // cannot erase an agreed term or resurrect a superseded one.
  const { rows: [row] } = await client.query<NegotiationLedger>(`
    WITH marks AS (
      SELECT round_number, perspective, ordinal, point->>'clauseId' AS clause_id,
        point->'change'->>'clause' AS clause, point->>'heading' AS heading,
        point->>'agreed' AS agreed, point->>'concession' AS concession,
        CASE WHEN point->>'position' = 'counter' THEN point->>'counter'
          ELSE point->'change'->>'incoming' END AS wording
      FROM crossclause.negotiation_round
      CROSS JOIN LATERAL jsonb_array_elements(points) WITH ORDINALITY AS items(point, ordinal)
      WHERE (organisation_id, project_id, contract_id) = ($1, $2, $3)
        AND (point->>'agreed' <> '' OR point->>'concession' <> 'none')
    ), ranked AS (
      SELECT *, agreed <> '' AND count(*) FILTER (WHERE agreed <> '') OVER recent = 1 AS current_agreement,
        concession <> 'none' AND count(*) FILTER (WHERE concession <> 'none') OVER recent = 1 AS current_concession
      FROM marks WINDOW recent AS (
        PARTITION BY clause_id, CASE WHEN clause_id IS NULL THEN round_number END, CASE WHEN clause_id IS NULL THEN ordinal END
        ORDER BY round_number DESC, ordinal DESC)
    )
    SELECT ${heads}, m.permission_role = 'owner' AS owner,
      coalesce((SELECT rules FROM crossclause.negotiation_policy WHERE organisation_id = $1
        ORDER BY version DESC LIMIT 1), '[]') AS rules,
      coalesce((SELECT jsonb_agg(jsonb_build_object(
        'number', round_number, 'role', perspective, 'clauseId', clause_id, 'clause', clause, 'heading', heading,
        'agreed', CASE WHEN current_agreement THEN agreed ELSE '' END,
        'concession', CASE WHEN current_concession THEN concession ELSE 'none' END, 'wording', wording
      ) ORDER BY round_number DESC, ordinal) FROM ranked WHERE current_agreement OR current_concession), '[]') AS terms
    ${access}
  `, keys(scope))
  return row ?? null
}

const summary = `
  round_number AS number, revision, sent, policy_version AS policy, label, party, perspective AS role,
  to_char(round_date, 'YYYY-MM-DD') AS date, actor_name AS author, recorded_at AS "savedAt",
  jsonb_array_length(jsonb_path_query_array(points, '$[*] ? (@.change.kind != "same")')) AS count,
  jsonb_array_length(jsonb_path_query_array(points, '$[*].concession ? (@ != "none")')) AS concessions,
  jsonb_array_length(jsonb_path_query_array(points, '$[*].agreed ? (@ != "")')) AS agreements
`

type Timed<T> = Omit<T, "savedAt"> & { savedAt: Date }

export async function listRounds(client: PoolClient, scope: ContractScope, before?: number): Promise<RoundSummary[] | null> {
  const { rows } = await client.query<Timed<RoundSummary>>(`
    SELECT ${summary} FROM crossclause.negotiation_round
    WHERE (organisation_id, project_id, contract_id) = ($1, $2, $3) AND EXISTS (SELECT ${access})
      AND ($5::integer IS NULL OR round_number < $5)
    ORDER BY round_number DESC LIMIT 20
  `, [...keys(scope), before ?? null])
  if (!rows.length && !await readLedgerVersions(client, scope)) return null
  return rows.map(row => ({ ...row, savedAt: row.savedAt.toISOString() }))
}

export async function openRound(client: PoolClient, scope: ContractScope, number: number): Promise<SavedRound | null> {
  const { rows: [row] } = await client.query<Timed<SavedRound>>(`
    SELECT ${summary}, points, reply FROM crossclause.negotiation_round
    WHERE (organisation_id, project_id, contract_id, round_number) = ($1, $2, $3, $5) AND EXISTS (SELECT ${access})
  `, [...keys(scope), number])
  return row ? { ...row, savedAt: row.savedAt.toISOString() } : null
}

export async function appendRound(client: PoolClient, scope: ContractScope, record: RoundRecord): Promise<LedgerResult> {
  if (record.previous >= 2_147_483_647 || Buffer.byteLength(JSON.stringify(record)) > 4 * 1024 * 1024) {
    return { status: "invalid" }
  }
  if (!await lockLedger(client, scope, "round")) return { status: "denied" }
  const number = record.previous + 1
  const values = [scope.organisationId, scope.projectId, scope.contractId, record.id, number, record.revision, record.sent,
    record.policy, record.label, record.party, record.date, record.role, JSON.stringify(record.points), record.reply]
  // The trigger verifies the three heads. An exact retry still succeeds if
  // another round or a policy update has since advanced the current version.
  const inserted = await client.query(`
    INSERT INTO crossclause.negotiation_round (organisation_id, project_id, contract_id, request_id, round_number,
      revision, sent, policy_version, label, party, round_date, perspective, points, reply)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
    ON CONFLICT DO NOTHING
  `, values)
  if (inserted.rowCount === 1) return { status: "saved", number }
  const retry = await client.query(`
    SELECT FROM crossclause.negotiation_round
    WHERE (organisation_id, project_id, contract_id, request_id) = ($1, $2, $3, $4)
      AND (round_number, revision, sent, policy_version, label, party, round_date, perspective, points, reply, actor_id)
        = ($5, $6, $7, $8, $9, $10, $11, $12, $13::jsonb, $14, $15)
  `, [...values, scope.actorId])
  return retry.rowCount === 1 ? { status: "saved", number } : { status: "conflict" }
}

export async function updateRules(client: PoolClient, scope: ContractScope, input: PolicyInput): Promise<LedgerResult> {
  if (input.policy >= 2_147_483_647) return { status: "invalid" }
  if (!(await lockLedger(client, scope, "policy"))?.owner) return { status: "denied" }
  const number = input.policy + 1
  const values = [scope.organisationId, input.id, number, JSON.stringify(input.rules)]
  const inserted = await client.query(`
    INSERT INTO crossclause.negotiation_policy (organisation_id, request_id, version, rules)
    VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING
  `, values)
  if (inserted.rowCount === 1) return { status: "saved", number }
  const retry = await client.query(`
    SELECT FROM crossclause.negotiation_policy
    WHERE (organisation_id, request_id, version, rules, actor_id) = ($1, $2, $3, $4::jsonb, $5)
  `, [...values, scope.actorId])
  return retry.rowCount === 1 ? { status: "saved", number } : { status: "conflict" }
}
