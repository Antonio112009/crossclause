// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool, PoolClient } from "pg"
import { noteSelectionLimit } from "../lib/clause-notes.ts"
import { proposalReplacement } from "../lib/clause-proposals.ts"
import { normaliseRationaleText, rationaleReferenceLimit } from "../lib/clause-rationale.ts"
import { readDraft } from "../lib/contract.ts"
import type { NegotiationBase, NegotiationOffer, NegotiationRequest, NegotiationResult } from "../lib/negotiation.ts"
import { exact } from "./agent-suggestions.ts"
import { documentConversationsEnabled } from "./chat-enabled.ts"
import { prepareClauseProposal } from "./clause-proposals.ts"
import { reviewWording } from "./contract-review.ts"
import type { ContractScope } from "./contracts.ts"
import { runMeteredReview, type ReviewBatchContext } from "./metered-review.ts"
import { negotiationInstructions, parseNegotiation, validNegotiation, validRevision } from "./negotiation-assessment.ts"
import { validUuid, withOrganisationRead, withOrganisationWrite } from "./organisations.ts"

export function negotiationsEnabled() {
  return process.env.CROSSCLAUSE_NEGOTIATION === "1"
}

export function authorisedScope(scope: ContractScope) {
  return negotiationsEnabled() && [scope.organisationId, scope.projectId, scope.contractId, scope.actorId]
    .every(id => typeof id === "string" && validUuid(id))
}

// Read both versions under the same database snapshot. A clause's display
// number can change between revisions. Only a stable ID identifies the clause.
export async function versions(client: PoolClient, scope: ContractScope, sent?: number, lock = false) {
  const { rows: [row] } = await client.query<{
    title: string; revision: number; sent: number; saved: Date; original: string; current: string | null
  }>(`
    SELECT c.title, c.head_revision AS revision, s.revision AS sent, s.created_at AS saved,
      s.draft::text AS original, CASE WHEN s.revision <> h.revision THEN h.draft::text END AS current
    FROM crossclause.contract AS c
    JOIN crossclause.contract_revision AS s USING (organisation_id, project_id, contract_id)
    JOIN crossclause.contract_revision AS h USING (organisation_id, project_id, contract_id)
    WHERE (c.organisation_id, c.project_id, c.contract_id) = ($1, $2, $3)
      AND s.revision = coalesce($4::integer, c.head_revision) AND h.revision = c.head_revision
      AND crossclause.can_edit_project($1, $2)
    ${lock ? "FOR UPDATE OF c" : ""}
  `, [scope.organisationId, scope.projectId, scope.contractId, sent ?? null])
  if (!row) return null
  const draft = readDraft(row.original)
  const wording = reviewWording(draft)
  const head = row.current ? readDraft(row.current) : draft
  const current = row.current ? reviewWording(head) : wording
  const byId = new Map(head.order.map((id, index) => [id, current[index]]))
  const clauses = wording.map(({ clause, heading, text }, index) => {
    const id = draft.order[index]
    const latest = byId.get(id)
    const conflict = !latest || latest.heading !== heading || latest.text !== text || latest.clause !== clause ||
      (head !== draft && JSON.stringify(draft.clauses[id]) !== JSON.stringify(head.clauses[id]))
    return { clause, id, heading, text, current: latest?.text ?? null, conflict }
  })
  const base: NegotiationBase = { sent: row.sent, revision: row.revision, savedAt: row.saved.toISOString(), clauses }
  return { base, title: row.title, wording, draft }
}

export async function readNegotiation(pool: Pool, scope: ContractScope, sent?: number) {
  if (!authorisedScope(scope) || (sent !== undefined && !validRevision(sent))) return null
  return withOrganisationRead(pool, scope, async client => {
    const documents = await versions(client, scope, sent)
    return documents ? { title: documents.title, base: documents.base } : null
  })
}

// Server-only context. The ordinary negotiation action cannot redeem the
// nested, conversation-bound approval for a specialist plan step.
type NegotiationPlan = ReviewBatchContext & {
  contractCreated: string
  version: number
  conversation: string
  clauseId: string
}

export async function reviewNegotiation(pool: Pool, scope: ContractScope, secret: string, request: NegotiationRequest,
  approval?: string, plan?: NegotiationPlan): Promise<NegotiationResult> {
  if (!authorisedScope(scope)) return { status: "denied" }
  if (!validNegotiation(request)) return { status: "invalid" }
  const { sent, revision, role, changes, locale, replyLocale } = request
  const result = await runMeteredReview(pool, scope, secret, request, approval, {
    batch: plan,
    basis: plan && { created: plan.contractCreated, version: plan.version },
    binding: plan ? ["plan-negotiation-v1", plan.conversation, plan.clauseId, sent, role, locale, replyLocale] :
      ["negotiation-v1", sent, role, locale, replyLocale],
    fields: ["question", "document"],
    enabled: policy => negotiationsEnabled() && documentConversationsEnabled() && policy.enabled &&
      policy.fields.includes("document") && policy.fields.includes("question") &&
      policy.purposes.includes("review") && policy.purposes.includes("drafting"),
    instructions: negotiationInstructions(request),
    prepare: async client => {
      const documents = await versions(client, scope, sent)
      if (!documents || documents.base.revision !== revision) return null
      if (plan && !documents.base.clauses.some(item => item.id === plan.clauseId && item.clause === changes[0].clause)) return null
      const clauses = documents.wording
      const numbered = changes.map(({ clause, kind, incoming, uncertain }, i) => ({
        item: i + 1, clause, kind, incoming, uncertain: uncertain || kind === "omit",
      }))
      for (const change of numbered) {
        if (change.clause === null) continue
        const original = clauses.find(item => item.clause === change.clause)
        if (!original || (change.kind === "replace" && change.incoming === original.text)) return null
      }
      return { input: JSON.stringify({ role, clauses, changes: numbered }), data: null }
    },
  })
  if (result.status === "preview") {
    const { data: _, ...preview } = result
    return preview
  }
  if (result.status !== "completed") return result
  const findings = parseNegotiation(result.text, changes)
  return findings ? { status: "reviewed", findings, model: result.model, pence: result.pence } : { status: "invalidReview" }
}

// Sharing creates a normal, undecided proposal. The author's response to the
// counterparty and the model's private assessment are never part of this input.
export async function proposeNegotiation(pool: Pool, scope: ContractScope, offer: NegotiationOffer) {
  if (!authorisedScope(scope) || !exact(offer, ["id", "sent", "revision", "clause", "incoming", "replacement", "reason", "source"]) ||
      typeof offer.id !== "string" || !validUuid(offer.id) || !validRevision(offer.sent) ||
      !validRevision(offer.revision) || offer.sent > offer.revision) return { status: "invalid" as const }
  const incoming = proposalReplacement(offer.incoming)
  const source = normaliseRationaleText(offer.source, rationaleReferenceLimit)
  if (!incoming || !source || !proposalReplacement(offer.replacement)) return { status: "invalid" as const }
  return withOrganisationWrite(pool, scope, async client => {
    const versionsAtDecision = await versions(client, scope, offer.sent, true)
    if (!versionsAtDecision || versionsAtDecision.base.revision !== offer.revision) return { status: "conflict" as const }
    const { base, draft } = versionsAtDecision
    const index = base.clauses.findIndex(item => item.clause === offer.clause)
    const original = base.clauses[index]
    if (!original || original.conflict) return { status: "conflict" as const }
    const id = draft.order[index]
    const paragraph = draft.clauses[id].content
    if (!original.text || original.text === incoming || original.text.length > noteSelectionLimit || paragraph?.length !== 1 ||
        paragraph[0].type !== "paragraph" || !paragraph[0].content?.every(node => node.type === "text")) {
      return { status: "invalid" as const }
    }
    const proposal = prepareClauseProposal(scope, {
      id: offer.id, clause: id, revision: offer.revision, original: original.text, replacement: offer.replacement,
      range: { from: 1, to: 1 + original.text.length }, reason: offer.reason,
      expectedEffect: incoming === offer.replacement ? "Adopt the returned wording." : "Offer alternative wording for discussion.",
      sources: [{ reference: source, note: "Sent revision " + offer.sent + ", clause " + offer.clause }],
      scenario: incoming === offer.replacement ? "" : "Counterparty wording: " + incoming,
    })
    if (!proposal) return { status: "invalid" as const }
    return proposal(client)
  })
}
