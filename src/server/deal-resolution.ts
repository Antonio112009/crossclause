// SPDX-License-Identifier: AGPL-3.0-only
import { randomUUID } from "node:crypto"
import type { Pool } from "pg"
import { previewClauseProposalEdits, type OrderedDraft } from "../lib/contract.ts"
import type { DealContext, DealDecision, DealPlan, DealSaved } from "../lib/deal-consistency.ts"
import { exact, maxEdits } from "./agent-suggestions.ts"
import { documentConversationsEnabled } from "./chat-enabled.ts"
import type { ContractScope } from "./contracts.ts"
import { dealPolicy, dealScope, evidenceDigest, recheckDeal } from "./deal-consistency.ts"
import { commitDeal } from "./deal-decisions.ts"
import { parseReplacements, resolutionInstructions } from "./deal-replacements.ts"
import { canResolveDeal, dealCurrent, resolutionDraft, resolveDeal } from "./deal-sources.ts"
import { comparison, proposal } from "./deal-ticket.ts"
import { runMeteredReview } from "./metered-review.ts"

type PlanData = { draft: OrderedDraft; sources: DealContext["sources"] }

export async function planDeal(pool: Pool, scope: ContractScope, secret: string, ticket: string,
  selected: number[], approval?: string): Promise<DealPlan> {
  if (!dealScope(scope) || !documentConversationsEnabled()) return { status: "denied" }
  const basis = comparison.read(secret, scope, ticket)
  if (basis === "expired") return { status: "expired" }
  if (!basis || !Array.isArray(selected) || !selected.length || selected.length > maxEdits) return { status: "invalid" }
  const { request } = basis
  const targets = basis.targets.filter(item => selected.includes(item.finding))
  if (targets.length !== selected.length) return { status: "invalid" }
  const run = await runMeteredReview<PlanData>(pool, scope, secret, request, approval, {
    binding: ["deal-resolution-v1", ticket],
    basis,
    fields: ["question", "document", "deal"],
    enabled: policy => dealPolicy(policy) && policy.purposes.includes("drafting"),
    instructions: resolutionInstructions(request.locale),
    current: async (client, lock) => await canResolveDeal(client, scope) && dealCurrent(client, scope, request, lock),
    prepare: async client => {
      if (!await canResolveDeal(client, scope)) return null
      const context = await resolveDeal(client, scope, request)
      if (!context || evidenceDigest(context) !== basis.digest) return null
      const draft = await resolutionDraft(client, scope, request.revision)
      return draft ? { data: { draft, sources: context.sources }, input: JSON.stringify({ ...context, targets }) } : null
    },
  })
  if (run.status === "preview") {
    const { data: _, ...preview } = run
    return preview
  }
  if (run.status !== "completed") return run
  const { data: { draft, sources }, text, model, pence, created, version } = run
  const parsed = parseReplacements(text, draft, targets, sources)
  if (!parsed) return { status: "invalidReview" }
  const { edits, summary } = parsed
  const plan = { status: "planned", model, pence, summary } as const
  if (!edits.length) return plan
  const projection = previewClauseProposalEdits(draft, edits.map((edit, i) =>
    ({ ...edit, number: i + 1, baseClause: draft.clauses[edit.clause] })))
  if (projection.status !== "ready") return { status: "invalidReview" }
  const set = { batch: randomUUID(), model, request, edits, created, version }
  const preview = await recheckDeal(pool, scope, secret, set, { projection: projection.draft }).catch(() => null)
  if (preview?.status === "denied") return { status: "withheld" }
  const replay = preview?.status === "preview" ? preview : undefined
  const offer = proposal.issue(secret, scope, { ...set, replayApproval: replay?.approval })
  return { ...plan, proposal: { ticket: offer, edits, replay } }
}

export async function decideDeal(pool: Pool, scope: ContractScope, secret: string, input: DealDecision): Promise<DealSaved> {
  if (!dealScope(scope) || !documentConversationsEnabled()) return { status: "denied" }
  if (input?.action === "accept") {
    if (input.replayApproval === undefined ? !exact(input, ["ticket", "action"]) :
        typeof input.replayApproval !== "string" || !input.replayApproval ||
        !exact(input, ["ticket", "action", "replayApproval"])) return { status: "invalid" }
  } else if (input?.action !== "reject" || !exact(input, ["ticket", "action", "reason"]) ||
    typeof input.reason !== "string") return { status: "invalid" }
  const batch = proposal.read(secret, scope, input.ticket)
  if (batch === "expired") return { status: "expired" }
  const approval = input.action === "accept" ? input.replayApproval : undefined
  if (!batch || (approval && approval !== batch.replayApproval)) return { status: "invalid" }
  const saved = await commitDeal(pool, scope, batch, input)
  if (saved.status !== "saved") return saved
  const { revision } = saved
  if (!revision) return { status: "saved", revision: null }
  // Commit before dispatch. A replay failure can never turn a successful
  // decision into an apparent failed save, or charge again on a retry.
  const replay = !approval ? undefined : saved.retry ? { status: "duplicate" as const }
    : await recheckDeal(pool, scope, secret, batch, { approval }).catch(() => ({ status: "uncertain" as const }))
  return { status: "saved", revision, targeted: [...new Set(batch.edits.map(edit => edit.finding))], replay }
}
