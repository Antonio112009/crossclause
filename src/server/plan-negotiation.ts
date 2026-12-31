// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import type { ReviewPlanRequest } from "../lib/chat-review-plan.ts"
import { depthFor, modelFor } from "../lib/model-chat.ts"
import type { NegotiationResult } from "../lib/negotiation.ts"
import { isPlanNegotiation } from "../lib/plan-negotiation.ts"
import { readProjectAiPolicy } from "./ai-policy.ts"
import { documentConversationsEnabled } from "./chat-enabled.ts"
import type { ContractScope } from "./contracts.ts"
import { readNegotiation, reviewNegotiation } from "./negotiation.ts"
import { validUuid } from "./organisations.ts"

type Batch = {
  issuance: { id: string; issued: string }
  contractCreated: string
  version: number
  settled?: (pence: number) => void
}

// Resolve the clause from the server's saved version. A conversation goal,
// facts, private history and other tools' findings never form part of this call.
export async function runPlanNegotiation(pool: Pool, scope: ContractScope, secret: string, request: ReviewPlanRequest,
  batch: Batch, approval?: string): Promise<NegotiationResult> {
  const { negotiation, revision, conversation, role, locale } = request
  if (!isPlanNegotiation(negotiation) || typeof conversation !== "string" || !validUuid(conversation)) return { status: "invalid" }
  if (!documentConversationsEnabled()) return { status: "denied" }
  const grant = request.route === undefined || request.depth === undefined ? await readProjectAiPolicy(pool, scope) : null
  const source = await readNegotiation(pool, scope, revision)
  if (!source || source.base.revision !== revision) return { status: "denied" }
  const sent = source.base.clauses.find(item => item.id === negotiation.clause)
  if (!sent || !sent.text.trim() || sent.text.trim() === negotiation.incoming.trim()) return { status: "invalid" }
  return reviewNegotiation(pool, scope, secret, {
    sent: revision, revision, role, locale, replyLocale: locale,
    route: request.route ?? modelFor("review", grant?.policy.routes),
    depth: request.depth ?? depthFor("review", grant?.policy.routes),
    changes: [{ clause: sent.clause, incoming: negotiation.incoming, kind: "replace", uncertain: false }],
  }, approval, { ...batch, conversation, clauseId: sent.id })
}
