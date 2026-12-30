// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import type { DashboardAgreement, DashboardData } from "../lib/memory-dashboard.ts"
import { listContractTests } from "./contract-test-store.ts"
import { testImpact } from "./contract-test-tracking.ts"
import { readDashboardProfiles } from "./memory-profiles.ts"
import { readOrganisation, withOrganisationRead, type OrganisationScope } from "./organisations.ts"

type Row = Omit<DashboardAgreement, "tests"> & { tested: boolean }

export async function readMemoryDashboard(pool: Pool, scope: OrganisationScope): Promise<DashboardData | null> {
  const member = await readOrganisation(pool, scope)
  if (member?.role !== "owner" && member?.role !== "editor") return null
  return withOrganisationRead(pool, scope, async client => {
    const profiles = await readDashboardProfiles(client, scope)
    const { rows } = await client.query<Row>(`
      SELECT c.project_id AS "projectId", c.contract_id AS "contractId", c.head_revision AS revision,
        c.title, p.name AS project, ARRAY(
          SELECT l.client_id FROM crossclause.project_client l
          WHERE (l.organisation_id, l.project_id) = (c.organisation_id, c.project_id)
        ) AS "clientIds", EXISTS (
          SELECT FROM crossclause.contract_test t
          WHERE (t.organisation_id, t.project_id, t.contract_id, t.actor_id) =
                (c.organisation_id, c.project_id, c.contract_id, $2)
        ) AS tested
      FROM crossclause.contract c JOIN crossclause.project p USING (organisation_id, project_id)
      WHERE c.organisation_id = $1 AND p.archived_at IS NULL AND crossclause.can_edit_project($1, c.project_id)
      ORDER BY tested DESC, p.name, c.title, c.contract_id
    `, [scope.organisationId, scope.actorId])
    const agreements: DashboardAgreement[] = []
    for (const { tested, ...item } of rows) {
      const agreement: DashboardAgreement = { ...item, tests: [] }
      if (tested) {
        const contract = { ...scope, projectId: item.projectId, contractId: item.contractId }
        const saved = await listContractTests(client, contract)
        const result = await testImpact(client, contract, item.revision, saved)
        if (result.status === "denied") continue
        if (result.status !== "impact") throw Error("Contract changed while reading memory")
        agreement.tests = saved.map((test, index) => ({ test, impact: result.tests[index] }))
      }
      agreements.push(agreement)
    }
    // A grant or client link can be removed between the profile and contract reads.
    const editable = new Map(agreements.map(row => [row.contractId, row]))
    const clients = new Set(agreements.flatMap(row => row.clientIds))
    const facts = profiles.facts.filter(fact => {
      const row = editable.get(fact.contractId)
      return row?.projectId === fact.projectId && (!fact.clientId || row.clientIds.includes(fact.clientId))
    })
    const visible = new Set(facts.map(fact => fact.id))
    return {
      facts, agreements, clients: profiles.clients.filter(row => clients.has(row.id)),
      conflicts: profiles.conflicts.filter(pair => visible.has(pair.left) && visible.has(pair.right)),
    }
  })
}
