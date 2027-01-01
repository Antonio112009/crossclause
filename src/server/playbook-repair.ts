// SPDX-License-Identifier: AGPL-3.0-only
import { randomUUID } from "node:crypto"
import type { Pool } from "pg"
import { previewClauseProposalEdits, readDraft, type OrderedDraft } from "../lib/contract.ts"
import type { RepairDecision, RepairDecisionResult, RepairProposal, RepairRequest, RepairResult } from "../lib/playbook-enforcement.ts"
import { validIntelligenceRequest, type IntelligenceResult } from "../lib/playbook-intelligence.ts"
import { selectedPlaybooks } from "./agent-playbooks.ts"
import { exact } from "./agent-suggestions.ts"
import { documentConversationsEnabled } from "./chat-enabled.ts"
import { reviewWording } from "./contract-review.ts"
import { readContractUpdate, type ContractScope } from "./contracts.ts"
import { runMeteredReview } from "./metered-review.ts"
import { validUuid, withOrganisationWrite } from "./organisations.ts"
import { intelligenceInstructions, parseIntelligenceAnswer } from "./playbook-evidence.ts"
import { parsePlaybookRepair, repairInstructions, type RepairCriterion } from "./playbook-repair-evidence.ts"
import { clearPlaybookRepair, currentPlaybookRepair, playbookAssociation, recordPlaybookReview } from "./playbook-records.ts"
import { suppressPlaybookWatch } from "./playbook-watch.ts"
import { commitReviewSet } from "./review-proposal-set.ts"
import { reviewTickets } from "./review-ticket.ts"

type Batch = {
  batch: string
  request: RepairRequest
  model: string
  edits: RepairProposal["edits"]
  created: string
  version: number
  replayApproval?: string
}
type Context = { draft: OrderedDraft; selected: RepairCriterion[]; criteria: string[]; association?: string }
const tickets = reviewTickets<Batch>("playbook-repair-v1")

function validRequest(request: RepairRequest) {
  if (!exact(request, ["revision", "locale", "route", "depth", "playbook", "criteria"])) return false
  const { criteria, ...base } = request
  return validIntelligenceRequest({ ...base, action: "assess" }) && base.revision < 2_147_483_647 &&
    Array.isArray(criteria) && criteria.length > 0 && criteria.length <= 6 && new Set(criteria).size === criteria.length &&
    [...criteria].every(number => Number.isInteger(number) && number > 0 && number <= 6)
}

// Quote the successor using a local projection. Only the actual revision
// attributed to this batch and actor can satisfy the approval at dispatch.
async function review(pool: Pool, scope: ContractScope, secret: string, request: RepairRequest,
  approval?: string, replay?: { basis: Batch; projection?: OrderedDraft }) {
  const { playbook, locale } = request
  const savedBatch = replay && !replay.projection ? replay.basis.batch : null
  const revision = request.revision + (savedBatch ? 1 : 0)
  const keys = [scope.organisationId, scope.projectId, scope.contractId]
  const charge: { pence?: number } = {}
  const failure: { status: "denied" | "changed" | "invalid" } = { status: "denied" }
  const result = await runMeteredReview<Context>(pool, scope, secret, { ...request, revision }, approval, {
    batch: { settled: pence => { charge.pence = pence } },
    basis: replay?.basis,
    previewNext: !!replay?.projection,
    binding: ["playbook-repair-v1", locale, playbook.id, playbook.version, ...request.criteria,
      ...(replay ? ["replay", replay.basis.batch] : [])],
    sourceBinding: data => data.association ?? "",
    fields: ["question", "document"],
    enabled: policy => documentConversationsEnabled() && policy.enabled && policy.purposes.includes("review") &&
      policy.purposes.includes("drafting") && policy.fields.includes("question") && policy.fields.includes("document"),
    instructions: replay ? intelligenceInstructions("assess", locale) : repairInstructions(locale),
    prepare: async client => {
      const items = await selectedPlaybooks(client, scope, secret, [playbook], false)
      if (!items) {
        failure.status = "changed"
        return null
      }
      const { criteria = [items[0].goal], role, clientId } = items[0]
      const association = await playbookAssociation(client, scope, clientId)
      if (clientId && !association) return null
      if (request.criteria.some(number => number > criteria.length)) {
        failure.status = "invalid"
        return null
      }
      const selected = request.criteria.map(criterion => ({ criterion, text: criteria[criterion - 1] }))
      const { rows: [row] } = await client.query<{ draft: string }>(`
        SELECT r.draft::text AS draft FROM crossclause.contract_revision r
        JOIN crossclause.contract c USING (organisation_id, project_id, contract_id)
        WHERE (r.organisation_id, r.project_id, r.contract_id, r.revision) = ($1, $2, $3, $4)
          AND c.head_revision = r.revision AND crossclause.can_discuss_contract($1, $2, $3)
          AND ($5::uuid IS NULL OR (r.proposal_batch AND r.request_id = $5 AND r.created_by = $6))
      `, [...keys, revision, savedBatch, scope.actorId])
      if (!row) return null
      const draft = replay?.projection ?? readDraft(row.draft)
      const clauses = reviewWording(draft)
      if (!clauses.some(row => row.text.trim())) return "empty"
      const input = JSON.stringify({ criteria: replay ? criteria : selected, role, clauses })
      return { input, data: { draft, selected, criteria, association } }
    },
    current: async (client, lock, prepared) => {
      if (!(await client.query("SELECT WHERE crossclause.can_discuss_contract($1, $2, $3)", keys)).rowCount) return false
      const selected = await selectedPlaybooks(client, scope, secret, [playbook], lock)
      if (selected && await playbookAssociation(client, scope, selected[0].clientId) === prepared.association) return true
      failure.status = "changed"
      return false
    },
  })
  if (result.status === "preview") {
    const { data: _, ...preview } = result
    return preview
  }
  if (result.status === "completed") return result
  return { status: result.status === "denied" ? failure.status : result.status, ...charge }
}

export async function runPlaybookRepair(pool: Pool, scope: ContractScope, secret: string, request: RepairRequest,
  approval?: string): Promise<RepairResult> {
  if (!validRequest(request)) return { status: "invalid" }
  const result = await review(pool, scope, secret, request, approval)
  if (result.status !== "completed") return result
  const { data: { draft, selected }, created, version, model, text, pence } = result
  const parsed = parsePlaybookRepair(text, draft, selected)
  if (!parsed) return { status: "invalidAnswer", pence }
  const proposal = { ...parsed, status: "proposed", model, pence } as const
  if (!parsed.edits.length) return proposal
  const projected = previewClauseProposalEdits(draft, parsed.edits.map((edit, i) =>
    ({ ...edit, number: i + 1, baseClause: draft.clauses[edit.clause] })))
  if (projected.status !== "ready") return { status: "invalidAnswer", pence }
  const basis = { batch: randomUUID(), request, model, edits: parsed.edits, created, version }
  const next = await review(pool, scope, secret, request, undefined, { basis, projection: projected.draft }).catch(() => null)
  if (next?.status === "denied" || next?.status === "changed") return { status: "withheld", pence }
  const replay = next?.status === "preview" ? { ...next, expires: Number(next.approval.split(".")[1]) + 300_000 } : undefined
  const expires = Date.now() + 30 * 60_000
  const ticket = tickets.issue(secret, scope, { ...basis, replayApproval: replay?.approval })
  const offer = { ...proposal, ticket, replay }
  const retained = await recordPlaybookReview(pool, scope, secret,
    { playbook: request.playbook, revision: request.revision, created, version, association: result.data.association },
    { pending: { proposal: offer, request, expires } }).catch(() => false)
  return retained ? offer : { status: "withheld", pence }
}

async function recheck(pool: Pool, scope: ContractScope, secret: string, basis: Batch, approval: string): Promise<IntelligenceResult> {
  const result = await review(pool, scope, secret, basis.request, approval, { basis })
  if (result.status !== "completed") return result
  const { data: { criteria, draft }, text, pence } = result
  const clauses = reviewWording(draft)
  const answer = parseIntelligenceAnswer("assess", text, { allowed: [], clauses, sources: criteria, count: criteria.length })
  if (answer?.status === "assessed") {
    const retained = await recordPlaybookReview(pool, scope, secret,
      { playbook: basis.request.playbook, revision: basis.request.revision + 1, created: result.created,
        version: result.version, association: result.data.association },
      { check: { findings: answer.findings, pence }, clauses }).catch(() => false)
    if (!retained) return { status: "withheld", pence }
  }
  return answer ? { ...answer, pence } : { status: "invalidAnswer", pence }
}

export async function decidePlaybookRepair(pool: Pool, scope: ContractScope, secret: string,
  input: RepairDecision): Promise<RepairDecisionResult> {
  if (!documentConversationsEnabled() || !secret ||
      ![scope.organisationId, scope.projectId, scope.contractId, scope.actorId].every(id => typeof id === "string" && validUuid(id))) {
    return { status: "denied" }
  }
  if (input?.action === "accept") {
    if (input.replayApproval === undefined ? !exact(input, ["ticket", "action"]) :
        typeof input.replayApproval !== "string" || !input.replayApproval ||
        !exact(input, ["ticket", "action", "replayApproval"])) return { status: "invalid" }
  } else if (input?.action !== "reject" || !exact(input, ["ticket", "action", "reason"]) ||
      typeof input.reason !== "string") return { status: "invalid" }
  const batch = tickets.read(secret, scope, input.ticket)
  if (batch === "expired") return { status: "expired" }
  const approval = input.action === "accept" ? input.replayApproval : undefined
  if (!batch || (approval && batch.replayApproval !== approval)) return { status: "invalid" }
  const { playbook } = batch.request
  // An expired optional quote must not silently turn an approval into a
  // save-only operation. Still return the receipt for an earlier decision.
  let expired = false
  const saved = await withOrganisationWrite(pool, scope, async client => {
    const result = await commitReviewSet(client, scope, batch, input, {
      fields: ["question", "document"],
      current: async retry => {
        if (!await selectedPlaybooks(client, scope, secret, [playbook], true)) return false
        expired = !retry && !!approval && Date.now() >= Number(approval.split(".")[1]) + 300_000
        return retry || (!expired && await currentPlaybookRepair(client, scope, secret, playbook, input.ticket))
      },
    })
    if (result.status === "saved" && !result.retry) {
      // A save retires every pending offer on the old revision via trigger.
      // Rejection only retires this one. A retry must never clear a later set.
      if (!result.revision) await clearPlaybookRepair(client, scope, playbook)
      else if (approval) await suppressPlaybookWatch(client, scope, playbook, result.revision)
    }
    return result
  })
  if (expired) return { status: "expired" }
  if (saved.status !== "saved") return saved
  const { revision } = saved
  if (!revision) return { status: "saved", revision: null }

  // A retry, including one that adds an approval, cannot dispatch a new call.
  // A failed or withheld replay must not obscure an already committed save.
  let replay: IntelligenceResult | undefined
  if (approval) replay = saved.retry ? { status: "duplicate" }
    : await recheck(pool, scope, secret, batch, approval).catch(() => ({ status: "uncertain" as const }))
  const latest = await readContractUpdate(pool, scope, batch.request.revision).catch(() => null)
  if (replay?.status === "assessed" && (!latest?.canEdit || latest.revision !== revision)) {
    replay = { status: "withheld", pence: replay.pence }
  }
  return { status: "saved", revision, update: latest?.canEdit ? latest.update : undefined, replay }
}
