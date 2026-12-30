// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool, PoolClient } from "pg"
import type { MemoryData, MemoryInput, MemoryOperation, MemoryResponse, TestRef } from "../lib/contract-tests.ts"
import { exact, prose } from "./agent-suggestions.ts"
import type { ContractScope } from "./contracts.ts"
import { validUuid, withOrganisationRead, withOrganisationWrite } from "./organisations.ts"

const uuid = (value: unknown): value is string => typeof value === "string" && validUuid(value)
const keys = ({ organisationId, actorId, projectId, contractId }: ContractScope) =>
  [organisationId, actorId, projectId, contractId]

function validRef(ref: unknown): ref is TestRef {
  return exact(ref, ["id", "version"]) && uuid(ref.id) && typeof ref.version === "number" &&
    Number.isInteger(ref.version) && ref.version >= 1 && ref.version <= 2_147_483_647
}

function readFact(value: unknown): MemoryInput | null {
  if (!exact(value, ["clientId", "kind", "text", "source"])) return null
  const { clientId, kind } = value
  if ((clientId !== null && !uuid(clientId)) ||
      (kind !== "confirmed" && kind !== "unknown" && kind !== "hypothetical")) return null
  const text = prose(value.text, 400)
  const source = prose(value.source, 200)
  return text && source !== null ? { clientId: clientId?.toLowerCase() ?? null, kind, text, source } : null
}

const editable = `
  FROM crossclause.contract
  WHERE (organisation_id, project_id, contract_id) = ($1, $3, $4)
    AND $2::uuid = nullif(current_setting('crossclause.actor_id', true), '')::uuid
    AND crossclause.can_edit_project($1, $3)
`

// The transaction-local agreement context lets PostgreSQL check the directory
// link even on a direct update or deletion by fact ID.
async function authorise(client: PoolClient, scope: ContractScope, mode: "read" | "pin" | "write") {
  const { rowCount } = await client.query(`
    SELECT set_config('crossclause.memory_project_id', project_id::text, true),
      set_config('crossclause.memory_contract_id', contract_id::text, true)
    ${editable}
  `, keys(scope))
  if (!rowCount) return false
  if (mode !== "read") {
    // Share the directory's link lock. Test admission may read in parallel,
    // but an editor's writes serialise slot allocation and fact corrections.
    await client.query(`
      SELECT pg_advisory_xact_lock_shared(hashtextextended('project-client-link:' || $1::uuid::text || ':' || $2::uuid::text, 0))
    `, [scope.organisationId, scope.projectId])
    const lock = mode === "write" ? "pg_advisory_xact_lock" : "pg_advisory_xact_lock_shared"
    await client.query(`
      SELECT ${lock}(hashtextextended('party-memory:' || $1::uuid::text || ':' || $2::uuid::text, 0))
    `, [scope.organisationId, scope.actorId])
  }
  return true
}

// Return the directory and facts from one snapshot, including after a mutation.
async function visible(client: PoolClient, scope: ContractScope): Promise<MemoryData | null> {
  const { rows: [row] } = await client.query<MemoryData>(`
    SELECT COALESCE((
      SELECT json_agg(json_build_object('id', d.client_id, 'name', d.name) ORDER BY d.name, d.client_id)
      FROM crossclause.project_client link JOIN crossclause.organisation_client d USING (organisation_id, client_id)
      WHERE link.organisation_id = $1 AND link.project_id = $3
    ), '[]') AS clients, COALESCE((
      SELECT json_agg(json_build_object('id', fact_id, 'version', version, 'updated', updated_at,
        'clientId', client_id, 'kind', kind, 'text', statement, 'source', source) ORDER BY updated_at DESC, fact_id)
      FROM crossclause.party_memory WHERE organisation_id = $1 AND actor_id = $2
    ), '[]') AS facts
    ${editable}
  `, keys(scope))
  return row ?? null
}

export async function readMemory(client: PoolClient, scope: ContractScope, lock = false): Promise<MemoryData | null> {
  if (!keys(scope).every(uuid) || !await authorise(client, scope, lock ? "pin" : "read")) return null
  return visible(client, scope)
}

function response(data: MemoryData | null): MemoryResponse {
  return data ? { status: "memory", ...data } : { status: "denied" }
}

export async function manageMemory(pool: Pool, scope: ContractScope, operation: MemoryOperation): Promise<MemoryResponse> {
  if (!keys(scope).every(uuid)) return { status: "denied" }
  if (operation?.action === "memory") {
    const { targets } = operation
    if (!exact(operation, targets === undefined ? ["action"] : ["action", "targets"]) ||
        (targets !== undefined && (!Array.isArray(targets) || targets.length > 40 ||
          !Array.from(targets).every(item => exact(item, ["projectId", "contractId", "clientId"]) &&
            uuid(item.projectId) && uuid(item.contractId) && (item.clientId === null || uuid(item.clientId)))))) {
      return { status: "invalid" }
    }
    return withOrganisationRead<MemoryResponse>(pool, scope, async client => {
      const memory = await readMemory(client, scope)
      if (!memory || !targets?.length) return response(memory)
      // A private review can remain open while its linked agreements are
      // visited in other tabs. Recheck the destinations on return.
      if (targets.some(item => item.clientId && !memory.clients.some(entry => entry.id === item.clientId))) return { status: "denied" }
      const { rowCount } = await client.query(`
        SELECT FROM jsonb_to_recordset($2::jsonb) a("projectId" uuid, "contractId" uuid, "clientId" uuid)
        JOIN crossclause.contract c ON (c.organisation_id, c.project_id, c.contract_id) = ($1, a."projectId", a."contractId")
        WHERE crossclause.can_edit_project($1, c.project_id)
          AND (a."clientId" IS NULL OR EXISTS (
            SELECT FROM crossclause.project_client WHERE (organisation_id, project_id, client_id) = ($1, c.project_id, a."clientId")
          ))
      `, [scope.organisationId, JSON.stringify(targets)])
      return rowCount === targets.length ? response(memory) : { status: "denied" }
    })
  }
  if (operation?.action !== "remember" && operation?.action !== "forget") return { status: "invalid" }
  const { ref } = operation
  const conflicts = operation.action === "remember" ? operation.conflicts : undefined
  if (conflicts !== undefined && (ref !== undefined || !Array.isArray(conflicts) ||
      conflicts.length < 1 || conflicts.length > 100 || !Array.from(conflicts).every(validRef) ||
      new Set(conflicts.map(item => item.id.toLowerCase())).size !== conflicts.length)) return { status: "invalid" }
  const fact = operation.action === "remember" ? readFact(operation.fact) : null
  if (operation.action === "forget"
    ? !validRef(ref) || !exact(operation, ["action", "ref"])
    : !fact || !exact(operation, ["action", "fact", ...(conflicts ? ["conflicts"] : ref ? ["ref"] : [])]) ||
      (ref !== undefined && !validRef(ref))) return { status: "invalid" }

  return withOrganisationWrite<MemoryResponse>(pool, scope, async client => {
    if (!await authorise(client, scope, "write")) return { status: "denied" }
    const owner = [scope.organisationId, scope.actorId]
    if (fact?.clientId) {
      const allowed = await client.query(`
        SELECT FROM crossclause.project_client WHERE (organisation_id, project_id, client_id) = ($1, $2, $3)
      `, [scope.organisationId, scope.projectId, fact.clientId])
      if (!allowed.rowCount) return { status: "denied" }
    }
    if (ref) {
      const identity = [...owner, ref.id, ref.version]
      const filter = "WHERE (organisation_id, actor_id, fact_id, version) = ($1, $2, $3, $4)"
      const result = fact ? await client.query(`
        UPDATE crossclause.party_memory SET kind = $6, statement = $7, source = $8
        ${filter} AND client_id IS NOT DISTINCT FROM $5
      `, [...identity, fact.clientId, fact.kind, fact.text, fact.source]) :
        await client.query(`DELETE FROM crossclause.party_memory ${filter}`, identity)
      if (!result.rowCount) return { status: "stale" }
    } else if (fact) {
      // The editor's write lock covers validation and both inserts. Reject
      // the whole suggestion if any compared statement has since changed.
      if (conflicts) {
        const matches = await client.query(`
          SELECT FROM jsonb_to_recordset($4::jsonb) r(id uuid, version integer)
          JOIN crossclause.party_memory p ON (p.fact_id, p.version) = (r.id, r.version)
          WHERE p.organisation_id = $1 AND p.actor_id = $2 AND p.client_id IS NOT DISTINCT FROM $3
          FOR SHARE OF p
        `, [...owner, fact.clientId, JSON.stringify(conflicts)])
        if (matches.rowCount !== conflicts.length) return { status: "stale" }
      }
      const result = await client.query<{ fact_id: string }>(`
        INSERT INTO crossclause.party_memory (organisation_id, client_id, slot, kind, statement, source)
        SELECT $1::uuid, $3::uuid, available.slot, $4, $5, $6
        FROM generate_series(1, 100) AS available(slot)
        WHERE NOT EXISTS (
          SELECT FROM crossclause.party_memory p WHERE p.organisation_id = $1 AND p.actor_id = $2
            AND p.client_id IS NOT DISTINCT FROM $3 AND p.slot = available.slot
        ) ORDER BY available.slot LIMIT 1
        RETURNING fact_id
      `, [...owner, fact.clientId, fact.kind, fact.text, fact.source])
      if (!result.rowCount) return { status: "limit" }
      if (conflicts) {
        await client.query(`
          INSERT INTO crossclause.party_memory_conflict (organisation_id, left_id, right_id, right_version)
          SELECT $1, $2, id, version FROM jsonb_to_recordset($3::jsonb) r(id uuid, version integer)
        `, [scope.organisationId, result.rows[0].fact_id, JSON.stringify(conflicts)])
      }
    }
    return response(await visible(client, scope))
  })
}
