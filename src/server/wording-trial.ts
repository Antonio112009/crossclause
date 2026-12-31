// SPDX-License-Identifier: AGPL-3.0-only
import { createHash } from "node:crypto"
import type { Pool, PoolClient } from "pg"
import { isClauseId } from "../lib/contract.ts"
import { depthFor, modelFor } from "../lib/model-chat.ts"
import type { OptionRequest, OptionResult } from "../lib/wording-options.ts"
import { trialLimit, type TrialRequest, type TrialResult } from "../lib/wording-trial.ts"
import { exact, prose } from "./agent-suggestions.ts"
import { readProjectAiPolicy } from "./ai-policy.ts"
import { semanticReviewEnabled } from "./chat-enabled.ts"
import { runMeteredReview } from "./metered-review.ts"
import { modelConnection } from "./model-catalogue.ts"
import { validRevision } from "./negotiation-assessment.ts"
import { validUuid, type OrganisationScope } from "./organisations.ts"
import { projectMapSnapshot } from "./project-link-map.ts"
import { optionInstructions, parseOptions, validOptions } from "./wording-options-evidence.ts"
import { parseTrial, trialEvidence, trialInstructions } from "./wording-trial-evidence.ts"

const uuid = (value: unknown) => typeof value === "string" && validUuid(value)

type Request = TrialRequest | OptionRequest

function location(request: Request, field: "replacement" | "alternatives") {
  if (!exact(request, ["mapProjectId", "trialStamp", "root", "revision", "original", field, "role", "locale"]) ||
      typeof request.trialStamp !== "string" || !/^[0-9a-f]{64}$/.test(request.trialStamp) ||
      !uuid(request.mapProjectId) || !validRevision(request.revision) || typeof request.root !== "string" ||
      (request.role !== "supplier" && request.role !== "customer") ||
      (request.locale !== "en-GB" && request.locale !== "ru") ||
      typeof request.original !== "string" || request.original.length > trialLimit) return
  if ("alternatives" in request) {
    if (!validOptions(request.original, request.alternatives)) return
  } else if (typeof request.replacement !== "string" || request.replacement.length > trialLimit ||
      !prose(request.replacement, trialLimit) || request.original.trim() === request.replacement.trim()) return
  const [id, clause, ...extra] = request.root.split(":")
  const [projectId, contractId, ...rest] = id.split("/")
  if (!uuid(projectId) || !uuid(contractId) || !isClauseId(clause) || extra.length || rest.length) return
  return { projectId, contractId, id }
}

type Context = Pick<ReturnType<typeof trialEvidence>, "passages"> & { digest: string; documents: number }
type Failure = "stale" | "denied" | "incomplete"

// Reconstruct the map as this actor at each boundary. Neither the browser nor
// the model can nominate extra passages, supply their text or authorise them.
async function resolve(client: PoolClient, scope: OrganisationScope, request: Request,
  id: string, version: number, lock: boolean): Promise<{ input: string; data: Context } | Failure> {
  const { map, revisions } = await projectMapSnapshot(client, { ...scope, projectId: request.mapProjectId })
  const source = map.contracts.find(contract => contract.id === id)
  if (!source?.canTrial) return "denied"
  if (map.trialStamp !== request.trialStamp || source.revision !== request.revision ||
      source.nodes.find(node => node.key === request.root)?.text !== request.original) return "stale"
  const { input, documents, links, passages, incomplete } = trialEvidence(map, request)
  if (incomplete) return "incomplete"
  const pins = documents.map(key => {
    const [projectId, contractId] = key.split("/")
    return { projectId, contractId, ...revisions.get(key)! }
  })
  // Check all contributing grants and generations in one snapshot, including
  // agreements from other projects. Only dispatch takes shared locks.
  const { rowCount } = await client.query(`
    SELECT FROM unnest($2::uuid[], $3::uuid[], $4::integer[], $5::uuid[], $6::text[])
      pin(project_id, contract_id, revision, request_id, created)
    JOIN crossclause.contract c USING (project_id, contract_id)
    JOIN crossclause.contract_revision r ON (r.organisation_id, r.project_id, r.contract_id, r.revision)
      = (c.organisation_id, c.project_id, c.contract_id, c.head_revision)
    JOIN crossclause.project_ai_policy($1, c.project_id) ai ON ai.version = $7
    WHERE c.organisation_id = $1 AND c.head_revision = pin.revision AND r.request_id = pin.request_id
      AND extract(epoch FROM c.created_at)::text = pin.created
      AND crossclause.can_edit_project($1, c.project_id)
      AND crossclause.can_discuss_contract($1, c.project_id, c.contract_id)
      AND ai.purposes @> ARRAY['review'] AND ai.fields @> ARRAY['question','document']
    ORDER BY c.project_id, c.contract_id
    ${lock ? "FOR SHARE OF c" : ""}
  `, [scope.organisationId, pins.map(p => p.projectId), pins.map(p => p.contractId), pins.map(p => p.revision),
    pins.map(p => p.requestId), pins.map(p => p.created), version])
  if (rowCount !== pins.length) return "denied"
  const digest = createHash("sha256").update(JSON.stringify([version, pins, links, [...passages], input])).digest("hex")
  return { input, data: { digest, passages, documents: documents.length } }
}

type Review = Exclude<TrialResult, { status: "analysed" }> |
  { status: "completed"; model: string; pence: number; text: string; data: Context }

// The server action fixes the operation. Both flows share the same access
// checks but a price for one can never authorise the other.
async function review(pool: Pool, scope: OrganisationScope, secret: string,
  field: "replacement" | "alternatives", request: Request, approval?: string): Promise<Review> {
  if (!secret || !uuid(scope.actorId) || !uuid(scope.organisationId)) return { status: "denied" }
  const root = location(request, field)
  if (!root) return { status: "invalid" }
  const contract = { ...scope, projectId: root.projectId, contractId: root.contractId }
  const grant = await readProjectAiPolicy(pool, contract)
  if (!grant || !semanticReviewEnabled(grant.policy)) return { status: "denied" }
  const route = modelFor("review", grant.policy.routes)
  const depth = modelConnection(route)?.choice.reasoning ? depthFor("review", grant.policy.routes) : "auto"
  let failure: Failure | undefined
  let paid: number | undefined
  const result = await runMeteredReview<Context>(pool, contract, secret,
    { revision: request.revision, route, depth }, approval, {
      binding: [field === "alternatives" ? "wording-options-v1" : "wording-trial-v1",
        request.mapProjectId, request.trialStamp, request.root, request.locale, grant.version],
      sourceBinding: data => data.digest,
      enabled: semanticReviewEnabled, fields: ["question", "document"],
      instructions: field === "alternatives" ? optionInstructions(request.locale) : trialInstructions(request.locale),
      batch: { settled: amount => { paid = amount } },
      prepare: async client => {
        const context = await resolve(client, scope, request, root.id, grant.version, false)
        if (typeof context !== "string") return context
        failure = context
        return null
      },
      current: async (client, lock, data) => {
        const live = await resolve(client, scope, request, root.id, grant.version, lock)
        return typeof live !== "string" && live.data.digest === data.digest
      },
    })
  if (result.status === "preview") {
    const { data, ...quote } = result
    return { ...quote, clauses: data.passages.size, documents: data.documents }
  }
  if (result.status !== "completed") {
    if (result.status === "denied" && failure) return { status: failure }
    return paid === undefined ? { status: result.status } : { status: result.status, pence: paid }
  }
  return result
}

export async function runWordingTrial(pool: Pool, scope: OrganisationScope, secret: string,
  request: TrialRequest, approval?: string): Promise<TrialResult> {
  const result = await review(pool, scope, secret, "replacement", request, approval)
  if (result.status !== "completed") return result
  const { data, model, pence, text } = result
  const findings = parseTrial(text, request.replacement, data.passages)
  return findings ? { status: "analysed", model, pence, findings } : { status: "invalidReview", pence }
}

export async function runWordingOptions(pool: Pool, scope: OrganisationScope, secret: string,
  request: OptionRequest, approval?: string): Promise<OptionResult> {
  const result = await review(pool, scope, secret, "alternatives", request, approval)
  if (result.status !== "completed") return result
  const { data, model, pence, text } = result
  const options = parseOptions(text, request, data.passages)
  return options ? { status: "analysed", model, pence, options } : { status: "invalidReview", pence }
}
