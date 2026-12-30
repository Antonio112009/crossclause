// SPDX-License-Identifier: AGPL-3.0-only
import type { PoolClient } from "pg"
import type { MemoryFact } from "../lib/contract-tests.ts"
import type { AgreementRef, DashboardProfiles, MemoryConflict, ProfileFact } from "../lib/memory-dashboard.ts"
import { memoryConflicts, readConflictLinks } from "./memory-conflicts.ts"
import type { OrganisationScope } from "./organisations.ts"
import { readMemory } from "./party-memory.ts"

// One agreement is sufficient to authorise the company and every client
// linked to its project. Prefer projects covering several clients at once.
async function representatives(client: PoolClient, scope: OrganisationScope) {
  const { rows } = await client.query<AgreementRef & { clients: string[] }>(`
    SELECT p.project_id AS "projectId", a.contract_id AS "contractId",
      ARRAY(SELECT client_id FROM crossclause.project_client
            WHERE organisation_id = $1 AND project_id = p.project_id) AS clients
    FROM crossclause.project p
    CROSS JOIN LATERAL (
      SELECT contract_id FROM crossclause.contract
      WHERE organisation_id = $1 AND project_id = p.project_id
      ORDER BY contract_id LIMIT 1
    ) a
    WHERE p.organisation_id = $1 AND crossclause.can_edit_project($1, p.project_id)
    ORDER BY p.project_id
  `, [scope.organisationId])
  return rows.sort((a, b) => b.clients.length - a.clients.length)
}

// Read under the same transaction-local agreement context as the live facts.
// Use PostgreSQL's JSON date format to retain sub-millisecond precision.
async function readHistory(client: PoolClient, scope: OrganisationScope, facts: MemoryFact[]) {
  const ids = facts.filter(fact => fact.version > 1).map(fact => fact.id)
  if (!ids.length) return []
  const { rows } = await client.query<Omit<MemoryFact, "clientId">>(`
    SELECT fact_id AS id, version, to_json(updated_at) AS updated, kind, statement AS text, source
    FROM crossclause.party_memory_version
    WHERE organisation_id = $1 AND actor_id = $2 AND fact_id = ANY($3::uuid[])
    ORDER BY fact_id, version DESC
  `, [scope.organisationId, scope.actorId, ids])
  return rows
}

export async function readDashboardProfiles(client: PoolClient, scope: OrganisationScope): Promise<DashboardProfiles> {
  const clients = new Map<string, { id: string; name: string }>()
  const facts = new Map<string, ProfileFact>()
  const links: MemoryConflict[] = []
  let company = false
  for (const { projectId, contractId, clients: ids } of await representatives(client, scope)) {
    if (company && ids.every(id => clients.has(id))) continue
    const agreement = { ...scope, projectId, contractId }
    const memory = await readMemory(client, agreement)
    if (!memory) continue
    company = true
    for (const entry of memory.clients) clients.set(entry.id, entry)
    const fresh = memory.facts.filter(fact => !facts.has(fact.id))
    for (const fact of fresh) facts.set(fact.id, { ...fact, projectId, contractId, history: [] })
    if (!fresh.length) continue
    for (const entry of await readHistory(client, scope, fresh)) {
      const current = facts.get(entry.id)
      if (current && current.version > entry.version) current.history.push({ ...entry, clientId: current.clientId })
    }
    for (const link of await readConflictLinks(client, agreement)) links.push(link)
  }
  const entries = [...facts.values()].sort((a, b) => b.updated.localeCompare(a.updated) || a.id.localeCompare(b.id))
  return {
    clients: [...clients.values()].sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id)),
    facts: entries,
    conflicts: memoryConflicts(entries, links),
  }
}
