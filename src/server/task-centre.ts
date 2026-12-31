// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool, PoolClient } from "pg"
import type { CentreCall, CentreSource, CentreTurn, CentreCase, CentreJob } from "../lib/task-centre.ts"
import { loadAgentDecisions } from "./agent-decisions.ts"
import { documentConversationsEnabled } from "./chat-enabled.ts"
import { type OrganisationScope, validUuid, withOrganisationRead } from "./organisations.ts"
import { loadReviewDecisions } from "./review-decisions.ts"

type Stored<T> = Omit<T, "createdAt"> & { createdAt: Date }
type CallRow = Stored<Omit<CentreCall, "simulation">> & { simulation: string | null }
type JobRow = Omit<CentreJob, "updatedAt" | "expiresAt"> & { updatedAt: Date; expiresAt: Date }

// Use the editor's own decision matching rules once per agreement. The same
// proposal ID may exist in different projects or on different agreements.
async function resolveDecisions(client: PoolClient, scope: OrganisationScope, turns: CentreTurn[]) {
  const groups = Map.groupBy(turns, turn => turn.projectId + "/" + turn.contractId)
  for (const group of groups.values()) {
    const { projectId, contractId } = group[0]
    const contract = { ...scope, projectId, contractId }
    const edits = group.flatMap(turn => turn.edits ?? [])
    const resolved = await loadAgentDecisions(client, contract, edits)
    const decisions = new Map(resolved.map(edit => [edit.id, edit]))
    const reviewed = await loadReviewDecisions(client, contract, group)
    for (const turn of group) {
      if (turn.edits) turn.edits = turn.edits.map(edit => decisions.get(edit.id) ?? edit)
      if (turn.review) turn.review.findings = turn.review.findings.map(item => reviewed.get(item.id) ?? item)
    }
  }
}

export async function readTaskCentre(pool: Pool, scope: OrganisationScope): Promise<CentreSource | null> {
  if (!documentConversationsEnabled() || !validUuid(scope.actorId) || !validUuid(scope.organisationId)) return null
  // One read-only snapshot prevents a concurrent save or settlement from
  // making the conversation, decision and cost views disagree.
  return withOrganisationRead(pool, scope, async client => {
    const keys = [scope.organisationId, scope.actorId]
    const member = await client.query(`
      SELECT FROM crossclause.membership
      WHERE organisation_id = $1 AND account_id = $2 AND revoked_at IS NULL AND permission_role IN ('owner', 'editor')
    `, keys)
    if (!member.rowCount) return null
    const { rows } = await client.query<Stored<CentreTurn>>(`
      SELECT t.project_id AS "projectId", p.name AS project, t.contract_id AS "contractId",
        c.title AS contract, c.head_revision AS head, t.request_id AS id, t.created_at AS "createdAt",
        t.conversation_id AS conversation, s.name AS session, t.revision, t.question, t.answer,
        t.model_usage AS usage, t.agent_edits AS edits, t.contract_review AS review,
        t.review_plan AS plan, r.plan_id AS successor, t.legal_research IS NOT NULL AS research
      FROM crossclause.document_conversation_turn AS t
      LEFT JOIN crossclause.review_continuation r
        USING (organisation_id, project_id, contract_id, actor_id, conversation_id, request_id)
      JOIN crossclause.document_conversation AS s
        USING (organisation_id, project_id, contract_id, actor_id, conversation_id)
      JOIN crossclause.contract AS c USING (organisation_id, project_id, contract_id)
      JOIN crossclause.project AS p USING (organisation_id, project_id)
      WHERE t.organisation_id = $1 AND t.actor_id = $2
        AND (t.model_usage IS NOT NULL OR t.review_plan IS NOT NULL)
        AND crossclause.can_edit_project(t.organisation_id, t.project_id)
      ORDER BY t.position
    `, keys)
    const turns = rows.map(row => ({ ...row, createdAt: row.createdAt.toISOString() }))
    await resolveDecisions(client, scope, turns)

    // This join runs as the application role. Simulation access can be
    // narrower than receipt access. Ambiguous matches stay separate.
    const { rows: receipts } = await client.query<CallRow>(`
      WITH simulation_calls AS (
        SELECT s.project_id, s.contract_id, charge->>'id' AS id, min(s.simulation_id::text) AS simulation
        FROM crossclause.dispute_simulation AS s
        CROSS JOIN LATERAL jsonb_array_elements(s.state->'charges') AS charge
        WHERE s.organisation_id = $1 AND s.actor_id = $2
        GROUP BY s.project_id, s.contract_id, charge->>'id'
        HAVING count(*) = 1
      )
      SELECT r.project_id AS "projectId", p.name AS project, r.contract_id AS "contractId",
        c.title AS contract, c.head_revision AS head, r.request_id AS id, r.reserved_at AS "createdAt",
        r.purpose, r.requested_model AS model, r.provider_label AS provider,
        r.max_pence AS "maxPence", r.actual_pence AS pence, s.simulation
      FROM crossclause.my_contract_calls() AS r
      JOIN crossclause.contract AS c ON (c.organisation_id, c.project_id, c.contract_id) = ($1, r.project_id, r.contract_id)
      JOIN crossclause.project AS p ON (p.organisation_id, p.project_id) = ($1, r.project_id)
      LEFT JOIN simulation_calls AS s ON r.purpose = 'review'
        AND (s.project_id, s.contract_id, s.id) = (r.project_id, r.contract_id, r.request_id::text)
      WHERE crossclause.can_edit_project($1, r.project_id)
      ORDER BY r.reserved_at, r.request_id
    `, keys)
    const calls = receipts.map(({ simulation, ...row }) => ({
      ...row, createdAt: row.createdAt.toISOString(), ...(simulation && { simulation }),
    }))
    // Only read queue metadata. The encrypted inputs and signed approval
    // belong to the worker, never to the browser or the task timeline.
    const { rows: jobs } = await client.query<JobRow>(`
      SELECT j.project_id AS "projectId", p.name AS project, j.contract_id AS "contractId",
        c.title AS contract, c.head_revision AS head, j.job_id AS id, j.revision,
        j.conversation_id AS conversation, s.name AS session, j.updated_at AS "updatedAt",
        j.expires_at AS "expiresAt", j.kind, j.state, j.reason, j.done, j.steps,
        j.request_ids AS "requestIds", j.max_pence AS "maxPence"
      FROM crossclause.background_task j
      JOIN crossclause.document_conversation s USING (organisation_id, project_id, contract_id, actor_id, conversation_id)
      JOIN crossclause.contract c USING (organisation_id, project_id, contract_id)
      JOIN crossclause.project p USING (organisation_id, project_id)
      WHERE j.organisation_id = $1 AND j.actor_id = $2 AND crossclause.can_edit_project($1, j.project_id)
      ORDER BY j.created_at, j.job_id
    `, keys)
    const source: CentreSource = { turns, calls }
    if (jobs.length) source.jobs = jobs.map(j => ({
      ...j, updatedAt: j.updatedAt.toISOString(), expiresAt: j.expiresAt.toISOString(),
    }))
    if (process.env.CROSSCLAUSE_DISPUTE_SIMULATION !== "1") return source
    const { rows: cases } = await client.query<Stored<CentreCase>>(`
      SELECT d.project_id AS "projectId", p.name AS project, d.contract_id AS "contractId",
        c.title AS contract, c.head_revision AS head, d.simulation_id AS id, d.started_at AS "createdAt",
        d.conversation_id AS conversation, s.name AS session, d.revision,
        d.state->'setup'->>'issue' AS issue, d.state->'assessment'->>'reasoning' AS assessment,
        d.state->'stopped' = 'true'::jsonb AS stopped, jsonb_array_length(d.state->'statements') AS statements,
        (d.state->'setup'->>'rounds')::int AS rounds
      FROM crossclause.dispute_simulation d
      JOIN crossclause.document_conversation s USING (organisation_id, project_id, contract_id, actor_id, conversation_id)
      JOIN crossclause.contract c USING (organisation_id, project_id, contract_id)
      JOIN crossclause.project p USING (organisation_id, project_id)
      WHERE d.organisation_id = $1 AND d.actor_id = $2
        AND crossclause.can_edit_project(d.organisation_id, d.project_id)
    `, keys)
    if (cases.length) source.cases = cases.map(c => ({ ...c, createdAt: c.createdAt.toISOString() }))
    return source
  }, "snapshot")
}
