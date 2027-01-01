// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool, PoolClient } from "pg"
import type { AiPolicy } from "../lib/ai-policy.ts"
import type { PlanKind } from "../lib/chat-review-plan.ts"
import { readDraft } from "../lib/contract.ts"
import { validIntelligenceRequest, type IntelligenceContext, type IntelligenceRequest,
  type IntelligenceResult } from "../lib/playbook-intelligence.ts"
import { selectedPlaybooks } from "./agent-playbooks.ts"
import { documentConversationsEnabled } from "./chat-enabled.ts"
import type { ContractScope } from "./contracts.ts"
import { reviewWording } from "./contract-review.ts"
import { runMeteredReview } from "./metered-review.ts"
import { intelligenceInstructions, parseIntelligenceAnswer } from "./playbook-evidence.ts"
import { playbookAssociation, recordPlaybookReview } from "./playbook-records.ts"
import { catalogue, tools } from "./review-planner.ts"

// Playbook drafting needs no wording. Only inspect the eligibility flag for
// the law tool when the editor is allowed to use full-document reviews.
async function permittedSteps(client: PoolClient, policy: AiPolicy, scope: ContractScope, revision: number): Promise<PlanKind[]> {
  if (!policy.fields.includes("document")) return ["integrity", "scenarios", "memory"]
  const { rows: [row] } = await client.query<{ eligible: boolean }>(`
    SELECT (governing_law_code = 'EW' AND intended_execution_date IS NOT NULL
      AND assessment_date <= (now() AT TIME ZONE 'UTC')::date) IS TRUE AS eligible
    FROM crossclause.contract_revision
    WHERE (organisation_id, project_id, contract_id, revision) = ($1, $2, $3, $4)
  `, [scope.organisationId, scope.projectId, scope.contractId, revision])
  return row ? catalogue(policy, row.eligible) : []
}

export async function runPlaybookIntelligence(pool: Pool, scope: ContractScope, secret: string,
  request: IntelligenceRequest, approval?: string,
  guard?: { current: (client: PoolClient, lock: boolean) => Promise<boolean>; alert?: boolean },
  issuance?: { id: string; issued: string }): Promise<IntelligenceResult> {
  if (!validIntelligenceRequest(request) || (guard && request.action !== "assess")) return { status: "invalid" }
  const { action, revision, locale } = request
  const refs = action === "assess" ? [request.playbook] : action === "recommend" ? request.candidates : []
  const charge: { pence?: number } = {}
  let changed = false
  const result = await runMeteredReview<IntelligenceContext & { association?: string }>(pool, scope, secret, request, approval, {
    batch: { issuance, settled: pence => { charge.pence = pence } },
    // Two versions can have identical model-visible content. Pin the ordered
    // private identities separately, without sending them to the provider.
    binding: ["playbook-intelligence-v1", action, locale, ...refs.flatMap(ref => [ref.id, ref.version])],
    sourceBinding: action === "assess" ? data => data.association ?? "" : undefined,
    fields: action === "draft" ? ["question"] : ["question", "document"],
    enabled: policy => documentConversationsEnabled() && policy.enabled && policy.purposes.includes("review") &&
      policy.fields.includes("question") && (action === "draft" || policy.fields.includes("document")),
    instructions: intelligenceInstructions(action, locale),
    prepare: async (client, policy) => {
      if (action === "draft") {
        const allowed = await permittedSteps(client, policy, scope, revision)
        if (!allowed.length) return null
        const descriptions = Object.fromEntries(allowed.map(kind => [kind, tools[kind]]))
        return { input: JSON.stringify({ description: request.description, tools: descriptions }),
          data: { allowed, clauses: [], sources: [request.description], count: 0 } }
      }
      const items = await selectedPlaybooks(client, scope, secret, refs, false)
      if (!items) {
        changed = true
        return null
      }
      const { rows: [row] } = await client.query<{ draft: string }>(`
        SELECT r.draft::text AS draft
        FROM crossclause.contract_revision r JOIN crossclause.contract c USING (organisation_id, project_id, contract_id)
        WHERE (r.organisation_id, r.project_id, r.contract_id, r.revision) = ($1, $2, $3, $4)
          AND c.head_revision = r.revision AND crossclause.can_edit_project($1, $2)
      `, [scope.organisationId, scope.projectId, scope.contractId, revision])
      if (!row) return null
      const clauses = reviewWording(readDraft(row.draft))
      if (!clauses.some(item => item.text.trim())) return "empty"
      if (action === "recommend") {
        const candidates = items.map(({ name, contractType, goal, criteria = [] }) => ({ name, contractType, goal, criteria }))
        const sources = candidates.map(item => [item.name, item.goal, item.contractType, ...item.criteria].join("\n"))
        return { input: JSON.stringify({ candidates, clauses }), data: { allowed: [], clauses, sources, count: items.length } }
      }
      const { criteria = [items[0].goal], role, clientId } = items[0]
      const association = await playbookAssociation(client, scope, clientId)
      if (clientId && !association) return null
      return { input: JSON.stringify({ criteria, role, clauses }),
        data: { allowed: [], clauses, sources: criteria, count: criteria.length, association } }
    },
    current: async (client, lock, prepared) => {
      if (!documentConversationsEnabled()) return false
      if (!refs.length) return true
      const selected = await selectedPlaybooks(client, scope, secret, refs, lock)
      changed = !selected || (action === "assess" &&
        await playbookAssociation(client, scope, selected[0].clientId) !== prepared.association)
      return !changed && (!guard || await guard.current(client, lock))
    },
  })
  if (result.status === "preview") {
    const { data, ...receipt } = result
    return receipt
  }
  if (result.status === "denied" && changed) return { status: "changed" }
  if (result.status !== "completed") return { ...result, ...charge }
  const answer = parseIntelligenceAnswer(action, result.text, result.data)
  if (request.action === "assess" && answer?.status === "assessed") {
    const retained = await recordPlaybookReview(pool, scope, secret,
      { playbook: request.playbook, revision, created: result.created, version: result.version, association: result.data.association },
      { check: { findings: answer.findings, pence: result.pence }, clauses: result.data.clauses,
        alert: guard?.alert }, guard?.current).catch(() => false)
    if (!retained) return { status: "withheld", pence: result.pence }
  }
  return answer ? { ...answer, pence: result.pence } : { status: "invalidAnswer", pence: result.pence }
}
