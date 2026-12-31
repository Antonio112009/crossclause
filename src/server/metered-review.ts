// SPDX-License-Identifier: AGPL-3.0-only
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto"
import type { Pool, PoolClient } from "pg"
import type { AiPolicy } from "../lib/ai-policy.ts"
import { modelFor, reasoningDepths, type ReasoningDepth } from "../lib/model-chat.ts"
import { prepareAiReservation, readProjectAiPolicy, settleAiRun } from "./ai-policy.ts"
import type { ContractScope } from "./contracts.ts"
import { estimatedPence, modelConnection } from "./model-catalogue.ts"
import { conversionRate, inputByteLimit, modelRequestBody, outputLimit, requestModelAnswer } from "./openai.ts"
import { validUuid, withOrganisationRead, withOrganisationWrite } from "./organisations.ts"

// Check the live edit grant and contract generation without loading any wording.
async function currentContract(client: PoolClient, scope: ContractScope, revision: number, version: number, lock = false) {
  const { rows: [row] } = await client.query<{ created: string }>(`
    SELECT extract(epoch FROM created_at)::text AS created FROM crossclause.contract
    WHERE (organisation_id, project_id, contract_id, head_revision) = ($1, $2, $3, $4)
      AND crossclause.can_edit_project($1, $2)
      AND EXISTS (SELECT FROM crossclause.project_ai_policy($1, $2) WHERE version = $5)
    ${lock ? "FOR SHARE" : ""}
  `, [scope.organisationId, scope.projectId, scope.contractId, revision, version])
  return row?.created
}

type ReviewInput = { route: string; depth: ReasoningDepth; revision: number }

// Server-only context for a multi-call approval. Replaying a preview with the
// same nonce lets the batch compare every signature before its first dispatch.
export type ReviewBatchContext = {
  issuance?: { id: string; issued: string }
  settled?: (pence: number) => void
}

type ReviewJob<T> = {
  batch?: ReviewBatchContext
  binding: readonly (string | number)[]
  // Pin server-resolved sources even when two versions have identical wording.
  sourceBinding?: (data: T) => string
  // Only used to disclose and sign a projected successor. Dispatch still
  // requires the real, saved successor and the exact same request body.
  previewNext?: boolean
  // A follow-up must still belong to the original contract and policy.
  basis?: { created: string; version: number }
  instructions: string | ((data: T) => string)
  fields: ["question"] | ["question", "document" | "deal" | "history"] | ["question", "document", "negotiation" | "deal"]
  enabled: (policy: AiPolicy) => boolean
  prepare: (client: PoolClient, policy: AiPolicy) => Promise<{ input: string; data: T } | "empty" | "size" | null>
  current?: (client: PoolClient, lock: boolean, prepared: T) => Promise<boolean>
}

type MeteredReview<T> =
  | { status: "preview"; model: string; provider: string; origin: string; depth: ReasoningDepth; retentionDays: number;
      instructions: string; input: string; bytes: number; maxPence: number; approval: string; data: T }
  | { status: "completed"; data: T; text: string; model: string; pence: number; created: string; version: number }
  | { status: "denied" | "invalid" | "budget" | "size" | "retention" | "expired" | "duplicate" | "unavailable" |
      "uncertain" | "withheld" }

// Shared admission for private, one-off reviews. Keep the job data server side.
// Only its exact input and instructions are visible to the model.
export async function runMeteredReview<T>(pool: Pool, scope: ContractScope, secret: string, request: ReviewInput,
  approval: string | undefined, job: ReviewJob<T>): Promise<MeteredReview<T> | { status: "empty" }> {
  const { organisationId, projectId, contractId, actorId } = scope
  if (!secret || ![organisationId, projectId, contractId, actorId].every(id => typeof id === "string" && validUuid(id))) {
    return { status: "denied" }
  }
  if (typeof request.route !== "string" || !reasoningDepths.includes(request.depth) ||
      !Number.isInteger(request.revision) || request.revision < 1 || request.revision > 2_147_483_647) return { status: "invalid" }
  const { revision, route, depth } = request
  if (job.previewNext && approval !== undefined) return { status: "invalid" }
  const grant = await readProjectAiPolicy(pool, scope)
  if (!grant || !job.enabled(grant.policy) || (job.basis && job.basis.version !== grant.version)) return { status: "denied" }
  const { policy, version } = grant
  if ((policy.provider !== "openai" && !(policy.provider === "compatible" && policy.routes)) ||
      (route !== modelFor("review", policy.routes) && !policy.routes?.choices?.includes(route))) return { status: "denied" }
  const connection = modelConnection(route)
  const rate = conversionRate()
  if (!connection || rate === null) return { status: "unavailable" }
  const { choice, key } = connection
  const { model, provider, origin, retentionDays } = choice
  if ((!connection.compatible && policy.provider !== "openai") || (depth !== "auto" && !choice.reasoning)) return { status: "denied" }
  if (retentionDays > policy.retentionDays) return { status: "retention" }
  const { created, payload } = await withOrganisationRead(pool, scope, async client => {
    // Preparation resolves any selected rule. Revalidate it separately only
    // during admission and after the provider returns.
    const created = await currentContract(client, scope, revision, version)
    return { created, payload: created && (!job.basis || job.basis.created === created) ? await job.prepare(client, policy) : null }
  })
  if (!created || !payload) return { status: "denied" }
  if (payload === "empty" || payload === "size") return { status: payload }
  const { input, data } = payload
  const binding = job.sourceBinding ? [...job.binding, job.sourceBinding(data)] : job.binding
  const current = async (client: PoolClient, lock = false) => {
    const generation = await currentContract(client, scope, revision, version, lock)
    if (!generation || (job.current && !await job.current(client, lock, data))) return
    return generation
  }
  const instructions = typeof job.instructions === "string" ? job.instructions : job.instructions(data)
  const body = modelRequestBody(connection, instructions, input, depth)
  const bytes = Buffer.byteLength(body)
  if (bytes > Math.min(policy.maxBytes, inputByteLimit)) return { status: "size" }
  const maxPence = estimatedPence(choice, rate, bytes + 512, outputLimit)
  if (maxPence > policy.runPence) return { status: "budget" }
  const sign = (id: string, issued: string) => createHmac("sha256", secret).update(JSON.stringify([
    binding, id, issued, actorId, organisationId, projectId, contractId, created, job.previewNext ? revision + 1 : revision,
    version, route, choice, key, rate, maxPence, body,
  ])).digest("base64url")
  if (approval === undefined) {
    const { id, issued } = job.batch?.issuance ?? { id: randomUUID(), issued: String(Date.now()) }
    return { status: "preview", data, model, provider, origin, depth, retentionDays, instructions, input, bytes, maxPence,
      approval: [id, issued, sign(id, issued)].join(".") }
  }
  if (typeof approval !== "string" || approval.length > 120) return { status: "expired" }
  const [id, issued, signature, ...extra] = approval.split(".")
  const age = Date.now() - Number(issued)
  if (!validUuid(id) || !/^\d{13}$/.test(issued) || age < 0 || age > 300_000 || extra.length ||
      !/^[\w-]{43}$/.test(signature ?? "") || !timingSafeEqual(Buffer.from(signature), Buffer.from(sign(id, issued)))) {
    return { status: "expired" }
  }

  const reserve = prepareAiReservation(scope, {
    id, version, provider: policy.provider, purpose: "review", fields: job.fields, bytes, retentionDays, maxPence,
    details: { contractId, model, route, depth, providerLabel: provider, pencePerDollar: rate },
  })
  if (!reserve) return { status: "denied" }
  // Recheck the exact revision in the reservation transaction. Release locks before dispatch.
  const admitted = await withOrganisationWrite(pool, scope, async client => {
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended('organisation-member-revocation:' || $1::uuid::text, 0))",
      [organisationId])
    if (await current(client, true) !== created) return "denied" as const
    return reserve(client)
  })
  if (admitted !== "reserved") return { status: admitted }
  const answer = await requestModelAnswer(connection, body).catch(() => null)
  if (!answer) return { status: "uncertain" }
  const { text, ...tokens } = answer
  const pence = estimatedPence(choice, rate, tokens.inputTokens, tokens.outputTokens)
  if (!await settleAiRun(pool, scope, id, pence, { model, ...tokens }).catch(() => false)) return { status: "uncertain" }
  job.batch?.settled?.(pence)
  if (!job.enabled(policy) || await withOrganisationRead(pool, scope, current).catch(() => null) !== created) return { status: "withheld" }
  return { status: "completed", text, model, data, pence, created, version }
}
