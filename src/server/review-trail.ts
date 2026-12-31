// SPDX-License-Identifier: AGPL-3.0-only
import { createHash } from "node:crypto"
import type { PoolClient } from "pg"
import { planKinds, type PlanKind, type PlanRecord } from "../lib/chat-review-plan.ts"
import type { ContractScope } from "./contracts.ts"
import { validUuid } from "./organisations.ts"

async function successor(client: PoolClient, scope: ContractScope, conversation: string, after: string) {
  const { rows } = await client.query<{ id: string }>(`
    SELECT plan_id AS id FROM crossclause.review_continuation
    WHERE (organisation_id, project_id, contract_id, actor_id, conversation_id, request_id)
      = ($1, $2, $3, $4, $5, $6)
  `, [scope.organisationId, scope.projectId, scope.contractId, scope.actorId, conversation, after])
  return rows[0]?.id
}

// This short transaction ends before any external call. Later stages of the
// same dispute retain their existing individual approvals and charge limits.
export async function claimContinuation(client: PoolClient, scope: ContractScope, conversation: string,
  after: string, plan: string) {
  const { rowCount } = await client.query(`
    INSERT INTO crossclause.review_continuation
      (organisation_id, project_id, contract_id, conversation_id, request_id, plan_id)
    VALUES ($1, $2, $3, $4, $5, $6)
    ON CONFLICT DO NOTHING
  `, [scope.organisationId, scope.projectId, scope.contractId, conversation, after, plan])
  return rowCount === 1 || await successor(client, scope, conversation, after) === plan
}

type Step = {
  id: string
  plan: PlanRecord
  pence: number | null
  findings: number | null
  high: number
  contradictions: number
  sources: number | null
}

const count = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0

// Only these counts and tool names may leave the installation on a new,
// separately approved history request. Absence of a count is not a clean result.
function summarise({ plan, pence, findings, high, contradictions, sources }: Step) {
  const kind = plan.steps[plan.stepIndex]
  if (kind === "integrity" || kind === "scenarios" || kind === "memory") {
    if (!plan.local || !count(plan.local.checked) || !count(plan.local.attention)) return null
    return { cost: 0, result: { kind, checked: plan.local.checked, attention: plan.local.attention } }
  }
  if (kind === "simulation" || kind === "negotiation") {
    return count(plan.chargedPence) ? { cost: plan.chargedPence, result: { kind } } : null
  }
  if (!count(pence)) return null
  if (kind === "research") return count(sources) ? { cost: pence, result: { kind, sources } } : null
  return count(findings) ? { cost: pence, result: { kind, findings, high, contradictions } } : null
}

// A continuation anchors to the last completed *request*, not the plan identifier.
// During dispatch, omit only the new plan's own steps to reproduce the same quote.
export async function readReviewTrail(client: PoolClient, scope: ContractScope, conversation: string,
  revision: number, after: string, activeId?: string) {
  if (typeof after !== "string" || !validUuid(after)) return null
  const { rows } = await client.query<Step>(`
    SELECT t.request_id AS id, t.review_plan AS plan, t.model_usage->'pence' AS pence,
      jsonb_array_length(t.contract_review->'findings') AS findings,
      jsonb_array_length(jsonb_path_query_array(t.contract_review, '$.findings[*] ? (@.severity == "high")')) AS high,
      jsonb_array_length(jsonb_path_query_array(t.contract_review, '$.findings[*] ? (@.kind == "contradiction")')) AS contradictions,
      jsonb_array_length(t.legal_research->'sources') AS sources
    FROM crossclause.document_conversation_turn t
    JOIN crossclause.contract c USING (organisation_id, project_id, contract_id)
    WHERE (t.organisation_id, t.project_id, t.contract_id, t.actor_id, t.conversation_id, t.revision)
      = ($1, $2, $3, $4, $5, $6)
      AND c.head_revision = t.revision AND crossclause.can_edit_project($1, $2)
      AND t.review_plan IS NOT NULL AND (t.review_plan->>'id') IS DISTINCT FROM $7::text
    ORDER BY t.position DESC LIMIT $8
  `, [scope.organisationId, scope.projectId, scope.contractId, scope.actorId, conversation, revision,
    activeId ?? null, planKinds.length])
  if (rows[0]?.id !== after) return null
  const reserved = await successor(client, scope, conversation, after)
  if (reserved && reserved !== activeId) return null
  const { role, steps, stepIndex, next } = rows[0].plan
  if (role !== "client" && role !== "supplier") return null
  const plans = new Set<string>()
  const completed = []
  const kinds: PlanKind[] = []
  let spentPence = 0
  let offset = 0
  while (offset < rows.length) {
    const plan = rows[offset].plan
    if (typeof plan.id !== "string" || !validUuid(plan.id) || plans.has(plan.id) ||
        plan.role !== role || plan.revision !== revision || !count(plan.maxPence) ||
        !Array.isArray(plan.steps) || plan.steps.length > planKinds.length ||
        !count(plan.stepIndex) || plan.stepIndex >= plan.steps.length ||
        new Set(plan.steps).size !== plan.steps.length || !plan.steps.every(kind => planKinds.includes(kind))) return null
    plans.add(plan.id)
    let subtotal = 0
    for (let index = plan.stepIndex; index >= 0; index--) {
      const step = rows[offset++]
      if (!step || step.plan.id !== plan.id || step.plan.stepIndex !== index || step.plan.after !== plan.after ||
          step.plan.role !== role || step.plan.revision !== revision || step.plan.maxPence !== plan.maxPence ||
          JSON.stringify(step.plan.steps) !== JSON.stringify(plan.steps)) return null
      if (step.plan.next !== undefined && (typeof step.plan.next !== "string" || !validUuid(step.plan.next) ||
          (offset > 1 && step.plan.next !== rows[offset - 2].id))) return null
      const summary = summarise(step)
      if (!summary || kinds.includes(summary.result.kind)) return null
      subtotal += summary.cost
      if (subtotal > plan.maxPence) return null
      completed.unshift(summary.result)
      kinds.unshift(summary.result.kind)
    }
    spentPence += subtotal
    if (!Number.isSafeInteger(spentPence)) return null
    if (plan.after === undefined) break
    if (rows[offset]?.id !== plan.after) return null
  }
  const pending = steps.slice(stepIndex + 1)
  if (pending.some(kind => kinds.includes(kind))) return null
  const binding = createHash("sha256").update(JSON.stringify(rows.slice(0, offset))).digest("hex")
  return { role, kinds, spentPence, pending, binding, completed, next }
}
