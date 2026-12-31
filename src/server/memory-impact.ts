// SPDX-License-Identifier: AGPL-3.0-only
import { randomUUID } from "node:crypto"
import type { Pool } from "pg"
import { isClauseId } from "../lib/contract.ts"
import type { ImpactDecision, ImpactEdit, ImpactFact, ImpactFailure, ImpactOperation,
  ImpactRequest, ImpactResponse, ImpactResult } from "../lib/memory-impact.ts"
import { depthFor, modelFor } from "../lib/model-chat.ts"
import { exact, maxEdits } from "./agent-suggestions.ts"
import { readProjectAiPolicy } from "./ai-policy.ts"
import { semanticReviewEnabled } from "./chat-enabled.ts"
import { impactInstructions, impactPayload, parseImpact } from "./memory-impact-evidence.ts"
import { resolveImpact, scanImpact, type ImpactContext } from "./memory-impact-sources.ts"
import { runMeteredReview } from "./metered-review.ts"
import { modelConnection } from "./model-catalogue.ts"
import { validRevision } from "./negotiation-assessment.ts"
import { validUuid, withOrganisationRead, withOrganisationWrite, type OrganisationScope } from "./organisations.ts"
import { commitReviewSet } from "./review-proposal-set.ts"
import { reviewTickets } from "./review-ticket.ts"

type Offer = {
  request: ImpactRequest; digest: string; version: number; model: string; edits: ImpactEdit[]
}
const offers = reviewTickets<Offer>("memory-impact-v1")
const uuid = (value: unknown) => typeof value === "string" && validUuid(value)
const targetKeys = ["projectId", "contractId", "fact"]
const validTarget = (target: ImpactFact) => uuid(target.projectId) && uuid(target.contractId) &&
  exact(target.fact, ["id", "version"]) && uuid(target.fact.id) && validRevision(target.fact.version)
const targetScope = (scope: OrganisationScope, target: ImpactFact) =>
  ({ ...scope, projectId: target.projectId, contractId: target.contractId })

function validRequest(input: ImpactRequest) {
  if (!exact(input, [...targetKeys, "roots", "locale"]) || !validTarget(input) ||
      (input.locale !== "ru" && input.locale !== "en-GB") || !Array.isArray(input.roots) ||
      !input.roots.length || input.roots.length > maxEdits) return false
  const seen = new Set<string>()
  for (const root of input.roots) {
    if (!exact(root, ["projectId", "contractId", "clause", "revision"]) ||
        !uuid(root.projectId) || !uuid(root.contractId) || !isClauseId(root.clause) || !validRevision(root.revision)) return false
    const key = root.projectId.toLowerCase() + "/" + root.contractId.toLowerCase() + "/" + root.clause
    if (seen.has(key)) return false
    seen.add(key)
  }
  return true
}

async function analyse(pool: Pool, scope: OrganisationScope, secret: string, request: ImpactRequest,
  approval?: string): Promise<ImpactResult> {
  // The profile may have been opened via an unrelated project. Attribute the
  // single, joint request to its first selected clause, checking every other
  // project's grant when resolving both the preview and the reservation.
  const first = request.roots[0]
  const contract = { ...scope, projectId: first.projectId, contractId: first.contractId }
  const grant = await readProjectAiPolicy(pool, contract)
  if (!grant) return { status: "denied" }
  const route = modelFor("review", grant.policy.routes)
  const depth = modelConnection(route)?.choice.reasoning ? depthFor("review", grant.policy.routes) : "auto"
  let failure: ImpactFailure | undefined
  let paid: number | undefined
  const result = await runMeteredReview<ImpactContext>(pool, contract, secret,
    { revision: first.revision, route, depth }, approval, {
      binding: ["memory-impact-v1", request.projectId, request.contractId, request.fact.id,
        request.fact.version, request.locale, grant.version],
      sourceBinding: context => context.digest,
      enabled: policy => semanticReviewEnabled(policy) && policy.purposes.includes("drafting") && policy.fields.includes("deal"),
      fields: ["question", "document", "deal"],
      instructions: impactInstructions(request.locale),
      batch: { settled: amount => { paid = amount } },
      prepare: async client => {
        const data = await resolveImpact(client, scope, request, false)
        if (data.status !== "ready") { failure = data; return null }
        if (!data.passages.some(p => p.text.trim())) return "empty"
        return { input: impactPayload(data), data }
      },
      current: async (client, lock, original) => {
        const latest = await resolveImpact(client, scope, request, lock)
        return latest.status === "ready" && latest.digest === original.digest &&
          impactPayload(latest) === impactPayload(original)
      },
    })
  if (result.status === "preview") {
    const { data, ...receipt } = result
    return { ...receipt, passages: data.passages }
  }
  if (result.status !== "completed") {
    if (result.status === "denied" && failure) return failure
    return paid === undefined ? { status: result.status } : { status: result.status, pence: paid }
  }
  const { data, text, pence, model, version } = result
  const report = parseImpact(text, data)
  if (!report) return { status: "invalidReview", pence }
  const ticket = report.edits.length ? offers.issue(secret, targetScope(scope, request),
    { request, digest: data.digest, version, model, edits: report.edits }) : undefined
  return {
    status: "analysed", ...report, passages: data.passages, pence, model, ticket,
    conditional: data.current.kind !== "confirmed" || (!!data.previous && data.previous.kind !== "confirmed"),
  }
}

async function accept(pool: Pool, scope: OrganisationScope, secret: string, target: ImpactFact,
  ticket: string): Promise<ImpactDecision> {
  const offer = offers.read(secret, targetScope(scope, target), ticket)
  if (offer === "expired") return { status: "expired" }
  if (!offer || offer.request.fact.id !== target.fact.id || offer.request.fact.version !== target.fact.version ||
      !offer.edits.length) return { status: "invalid" }
  const grant = await readProjectAiPolicy(pool, { ...scope, projectId: offer.request.roots[0].projectId })
  if (!grant || grant.version !== offer.version || !semanticReviewEnabled(grant.policy)) return { status: "denied" }
  return withOrganisationWrite<ImpactDecision>(pool, scope, async client => {
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended('organisation-member-revocation:' || $1::uuid::text, 0))",
      [scope.organisationId])
    const latest = await resolveImpact(client, scope, offer.request, true)
    if (latest.status !== "ready") return latest
    if (latest.digest !== offer.digest) return { status: "stale" }
    const groups = new Map<ImpactContext["documents"][number], ImpactEdit[]>()
    for (const edit of offer.edits) {
      const passage = latest.passages.find(p => p.key === edit.key)
      const document = latest.documents.find(d => d.projectId === passage?.projectId && d.contractId === passage?.contractId)
      if (!document || !passage || passage.clause !== edit.clause) return { status: "stale" }
      const group = groups.get(document) ?? []
      group.push(edit)
      groups.set(document, group)
    }

    // All sources are already pinned. A per-document proposal adapter can
    // return a logical failure, so also undo earlier documents on that path.
    await client.query("SAVEPOINT impact_set")
    const revisions = []
    for (const [{ projectId, contractId, revision, created }, edits] of groups) {
      const saved = await commitReviewSet(client, { ...scope, projectId, contractId }, {
        request: { revision }, model: offer.model, version: offer.version, batch: randomUUID(), created, edits,
      }, { action: "accept" }, {
        fields: ["question", "document", "deal"], current: async retry => !retry,
      })
      if (saved.status !== "saved" || !saved.revision) {
        await client.query("ROLLBACK TO SAVEPOINT impact_set")
        return { status: saved.status === "saved" ? "stale" : saved.status }
      }
      revisions.push({ projectId, contractId, revision: saved.revision })
    }
    return { status: "saved", revisions }
  })
}

export async function runMemoryImpact(pool: Pool, scope: OrganisationScope, secret: string,
  operation: ImpactOperation): Promise<ImpactResponse> {
  if (!secret || !uuid(scope.actorId) || !uuid(scope.organisationId)) return { status: "denied" }
  if (operation?.action === "analyse" && exact(operation, ["action", "request",
    ...(operation.approval === undefined ? [] : ["approval"])]) && validRequest(operation.request)) {
    return analyse(pool, scope, secret, operation.request, operation.approval)
  }
  if ((operation?.action === "scan" || operation?.action === "accept") &&
      exact(operation, operation.action === "scan" ? ["action", "target"] : ["action", "target", "ticket"]) &&
      exact(operation.target, targetKeys) && validTarget(operation.target)) {
    if (operation.action === "accept") return accept(pool, scope, secret, operation.target, operation.ticket)
    return withOrganisationRead(pool, scope, client => scanImpact(client, scope, operation.target))
  }
  return { status: "invalid" }
}
