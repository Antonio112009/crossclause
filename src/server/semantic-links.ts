// SPDX-License-Identifier: AGPL-3.0-only
import { createHmac, randomUUID } from "node:crypto"
import type { Pool, PoolClient } from "pg"
import { proposalKey, type ProposalRoot } from "../lib/proposal-impact.ts"
import type { SemanticDecisionResult, SemanticEvidence, SemanticFinding, SemanticRemoval, SemanticSuggestion } from "../lib/semantic-impact.ts"
import { validUuid, withOrganisationRead, withOrganisationWrite, type OrganisationScope } from "./organisations.ts"
import { reviewTickets } from "./review-ticket.ts"

export type SemanticPin = Omit<ProposalRoot, "clause"> & { requestId: string; created: string }
type Offer = {
  id: string; from: ProposalRoot; to: ProposalRoot; pins: SemanticPin[]; version: number; dismissal: string
}

const offers = reviewTickets<Offer>("semantic-link-v1")
const root = ({ projectId, contractId, revision, clause }: ProposalRoot) => ({ projectId, contractId, revision, clause })
const uuid = (value: unknown) => typeof value === "string" && validUuid(value)

// A decision concerns the two saved clauses, independently of whether the
// author subsequently adopts the text. Keep the draft and explanation out
// of the ticket and the database, including on a private rejection.
export async function offerSemanticLinks(pool: Pool, scope: OrganisationScope, secret: string,
  data: SemanticEvidence & { pins: SemanticPin[] }, findings: SemanticFinding[], version: number): Promise<SemanticSuggestion[]> {
  if (!findings.length) return []
  const byAlias = new Map(data.passages.map(row => [row.key, row]))
  const edits = data.changes.map(({ key, original, replacement }) => [proposalKey(byAlias.get(key)!), original, replacement])
  const batch = findings.map(finding => {
    const change = data.changes.find(item => item.id === finding.edit)!
    // Graph arrows start at the clause that relies on the edited one.
    const from = root(byAlias.get(finding.target)!)
    const to = root(byAlias.get(change.key)!)
    const dismissal = createHmac("sha256", secret).update(JSON.stringify([
      "dismiss-link-v1", scope.organisationId, scope.actorId, data.pins, edits, from, to,
    ])).digest("hex")
    const offer = { id: randomUUID(), from, to, dismissal, pins: data.pins, version }
    const ticket = offers.issue(secret, { ...scope, ...from }, offer)
    return { finding, dismissal, ticket: from.projectId + "/" + from.contractId + "/" + ticket }
  })
  const dismissed = await withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<{ dismissal: string }>(`
      SELECT dismissal FROM crossclause.semantic_link WHERE organisation_id = $1 AND actor_id = $2
        AND decision = 'rejected' AND dismissal = ANY($3::text[])
    `, [scope.organisationId, scope.actorId, batch.map(row => row.dismissal)])
    return new Set(rows.map(row => row.dismissal))
  })
  return batch.map(({ finding, dismissal, ticket }) => ({
    ...finding, ticket, ...(dismissed.has(dismissal) && { rejected: true as const }),
  }))
}

async function lockDecisions(client: PoolClient, organisationId: string) {
  await client.query("SELECT pg_advisory_xact_lock(hashtextextended('organisation-member-revocation:' || $1::uuid::text, 0))",
    [organisationId])
}

// Check all sources, including any third agreement that informed the analysis.
// A new contract or revision reusing an identifier cannot replace the original.
async function checkSources(client: PoolClient, scope: OrganisationScope, { pins, version }: Offer) {
  const { rows } = await client.query<{ current: boolean }>(`
    SELECT c.head_revision = p.revision AND r.request_id = p.request AND
      extract(epoch FROM c.created_at)::text = p.created AS current
    FROM unnest($2::uuid[], $3::uuid[], $4::integer[], $5::uuid[], $6::text[])
      p(project_id, contract_id, revision, request, created)
    JOIN crossclause.contract c USING (project_id, contract_id)
    JOIN crossclause.contract_revision r ON (r.organisation_id, r.project_id, r.contract_id, r.revision)
      = (c.organisation_id, c.project_id, c.contract_id, c.head_revision)
    JOIN crossclause.project_ai_policy($1, c.project_id) ai ON ai.version = $7
    WHERE c.organisation_id = $1 AND crossclause.can_edit_project($1, c.project_id)
      AND crossclause.can_discuss_contract($1, c.project_id, c.contract_id)
    ORDER BY c.project_id, c.contract_id FOR SHARE OF c
  `, [scope.organisationId, pins.map(p => p.projectId), pins.map(p => p.contractId), pins.map(p => p.revision),
    pins.map(p => p.requestId), pins.map(p => p.created), version])
  if (rows.length !== pins.length) return "denied"
  return rows.every(row => row.current) ? "current" : "stale"
}

export async function decideSemanticLink(pool: Pool, scope: OrganisationScope, secret: string, ticket: string,
  decision: "confirm" | "reject"): Promise<SemanticDecisionResult> {
  if (!secret || !uuid(scope.actorId) || !uuid(scope.organisationId)) return { status: "denied" }
  if ((decision !== "confirm" && decision !== "reject") ||
      typeof ticket !== "string" || ticket.length > 65536) return { status: "invalid" }
  const [projectId, contractId, proof, ...extra] = ticket.split("/")
  if (!uuid(projectId) || !uuid(contractId) || extra.length) return { status: "invalid" }
  const offer = offers.read(secret, { ...scope, projectId, contractId }, proof)
  if (offer === "expired") return { status: "expired" }
  if (!offer) return { status: "invalid" }

  const { id, from, to, dismissal } = offer
  const { organisationId, actorId } = scope
  return withOrganisationWrite<SemanticDecisionResult>(pool, scope, async client => {
    await lockDecisions(client, organisationId)
    const access = await checkSources(client, scope, offer)
    if (access !== "current") return { status: access }
    const { rows: [previous] } = await client.query<{ id: string; decision: string; removed: boolean }>(`
      SELECT id, decision, removed_at IS NOT NULL AS removed
      FROM crossclause.semantic_link
      WHERE organisation_id = $1 AND (id = $2 OR (actor_id = $3 AND dismissal = $4))
      ORDER BY id = $2 DESC LIMIT 1
    `, [organisationId, id, actorId, dismissal])
    if (previous) {
      if (previous.removed) return { status: "conflict" }
      if (previous.decision === "confirmed" && decision === "confirm") return { status: "confirmed", id }
      if (previous.decision === "rejected" && decision === "reject") return { status: "rejected" }
      return { status: "conflict" }
    }
    const confirm = decision === "confirm"
    const { rowCount } = await client.query(`
      INSERT INTO crossclause.semantic_link
        (organisation_id, id, project_id, contract_id, clause_id, revision, target_project_id,
         target_contract_id, target_clause_id, target_revision, decision, dismissal)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
      ON CONFLICT DO NOTHING
    `, [organisationId, id, from.projectId, from.contractId, from.clause, from.revision,
      to.projectId, to.contractId, to.clause, to.revision, confirm ? "confirmed" : "rejected", confirm ? null : dismissal])
    if (!rowCount) return { status: "conflict" }
    return confirm ? { status: "confirmed", id } : { status: "rejected" }
  })
}

export async function removeSemanticLink(pool: Pool, scope: OrganisationScope, id: string): Promise<SemanticRemoval> {
  if (!uuid(scope.actorId) || !uuid(scope.organisationId)) return { status: "denied" }
  if (!uuid(id)) return { status: "invalid" }
  return withOrganisationWrite<SemanticRemoval>(pool, scope, async client => {
    await lockDecisions(client, scope.organisationId)
    const { rowCount } = await client.query(`
      UPDATE crossclause.semantic_link SET removed_at = clock_timestamp()
      WHERE organisation_id = $1 AND id = $2 AND decision = 'confirmed' AND removed_at IS NULL
        AND crossclause.can_discuss_contract($1, project_id, contract_id)
        AND crossclause.can_discuss_contract($1, target_project_id, target_contract_id)
    `, [scope.organisationId, id])
    return { status: rowCount ? "removed" : "denied" }
  })
}
