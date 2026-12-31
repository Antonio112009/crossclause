// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool, PoolClient } from "pg"
import type { AgentEdit } from "../lib/agent-edits.ts"
import { clauseOutline } from "../lib/clause-hierarchy.ts"
import { excerpt, isClauseId, readClauseProposalPassage, readDraft } from "../lib/contract.ts"
import { contractRevisionNumber } from "../lib/contract-links.ts"
import { independentReviewFindings, type ContractReview, type ReviewDecision, type ReviewDecisionResult, type ReviewFinding } from "../lib/contract-review.ts"
import { maxChallenges, readDispute, validAttack } from "./contract-attack.ts"
import { documentConversationsEnabled } from "./chat-enabled.ts"
import { prepareClauseProposalDecisions } from "./clause-proposal-decisions.ts"
import { prepareClauseProposal } from "./clause-proposals.ts"
import type { ContractScope } from "./contracts.ts"
import { validUuid, withOrganisationWrite } from "./organisations.ts"

const decisionKeys = new Set(["conversation", "turn", "finding", "revision", "status", "reason"])
const identifier = (id: unknown): id is string => typeof id === "string" && validUuid(id)
const proposalReason = (model: string, edit: AgentEdit) => "AI · " + model + " — " + edit.reason

// These IDs and original passages come from the private turn, never the decision request.
export function validReviewGroups(review: ContractReview, revision: number) {
  const { attack } = review
  if (!Array.isArray(review.findings) || review.findings.length > (attack ? maxChallenges : 6)) return false
  if (attack !== undefined) {
    if (!attack) return false
    const { focusLabel, ...setup } = attack
    if (!validAttack(setup) || (setup.focus ? !focusLabel : focusLabel !== undefined)) return false
  }
  const ids = new Set<string>()
  let count = 0
  for (const finding of review.findings) {
    if (!identifier(finding?.id) || ids.has(finding.id) || !Array.isArray(finding.edits) ||
        !Array.isArray(finding.evidence)) return false
    ids.add(finding.id)
    const cited = new Set(finding.evidence.map(item => item?.clause))
    if (attack) {
      if (!readDispute(finding.dispute) || finding.kind !== "risk" || finding.party !== attack.protectedParty ||
          !finding.question || (attack.focus && !finding.evidence.some(source => source?.clause === attack.focus))) return false
    } else if (finding.dispute !== undefined) return false
    if (cited.size < (attack ? 1 : 2) || cited.size !== finding.evidence.length || finding.evidence.some(item => !isClauseId(item?.clause) || item.revision !== revision ||
        typeof item.quote !== "string" || !item.quote.trim())) return false
    for (const edit of finding.edits) {
      if (!identifier(edit?.id) || ids.has(edit.id) || edit.status !== "pending" ||
          !finding.evidence.some(source => source.clause === edit.clause && source.quote.includes(edit.original)) ||
          edit.proposalNumber !== undefined || edit.appliedRevision !== undefined || edit.sources !== undefined) return false
      ids.add(edit.id)
      count++
    }
  }
  return count <= 8
}

type ReviewTurn = { review: ContractReview | null; revision: number; usage: { model: string } | null }
type Decision = Pick<AgentEdit, "id" | "clause" | "from" | "to" | "original" | "replacement" | "reason" | "expectedEffect"> & {
  batch: string; number: number; base: number; reviewed: number; applied: number | null
  status: string; own: boolean
}

// Resolve all open conversations in one read. A partial, mixed or unrelated
// team batch cannot make the private finding appear decided.
export async function loadReviewDecisions(client: PoolClient, scope: ContractScope, turns: ReviewTurn[]) {
  const resolved = new Map<string, ReviewFinding>()
  const groups = turns.flatMap(turn => turn.review && turn.usage ? turn.review.findings
    .filter(finding => finding.edits.length)
    .map(finding => ({ finding, revision: turn.revision, model: turn.usage!.model })) : [])
  if (!groups.length) return resolved
  const { rows } = await client.query<Decision>(`
    SELECT d.batch_id AS batch, p.proposal_id AS id, p.proposal_number AS number, p.clause_id AS clause,
      p.base_revision AS base, p.range_start AS "from", p.range_end AS "to",
      p.original_text AS original, p.replacement_text AS replacement, p.reason, p.expected_effect AS "expectedEffect",
      d.status, d.reviewed_revision AS reviewed, d.applied_revision AS applied,
      (p.author_id = $4 AND d.author_id = $4 AND p.risk_scenario IS NULL AND p.sources = '[]'::jsonb) AS own
    FROM crossclause.clause_proposal_decision d
    JOIN crossclause.clause_change_proposal p USING (organisation_id, project_id, contract_id, proposal_id)
    WHERE (d.organisation_id, d.project_id, d.contract_id) = ($1, $2, $3) AND d.batch_id = ANY($5::uuid[])
  `, [scope.organisationId, scope.projectId, scope.contractId, scope.actorId, groups.map(group => group.finding.id)])
  const batches = Map.groupBy(rows, row => row.batch)
  for (const { finding, revision, model } of groups) {
    const batch = batches.get(finding.id)
    if (!batch || batch.length !== finding.edits.length) continue
    const { status, reviewed, applied } = batch[0]
    if ((status !== "accepted" && status !== "rejected") || reviewed < revision ||
        (status === "accepted" ? applied !== reviewed + 1 : applied !== null)) continue
    const records = new Map(batch.map(row => [row.id, row]))
    if (!finding.edits.every(edit => {
      const row = records.get(edit.id)
      return row?.own && row.status === status && row.applied === applied && row.reviewed === reviewed &&
        row.base === revision && row.clause === edit.clause && row.from === edit.from && row.to === edit.to &&
        row.original === edit.original && row.replacement === edit.replacement && row.reason === proposalReason(model, edit) &&
        row.expectedEffect === edit.expectedEffect
    })) continue
    resolved.set(finding.id, { ...finding, edits: finding.edits.map(edit => ({
      ...edit, status, proposalNumber: records.get(edit.id)!.number, ...(applied !== null && { appliedRevision: applied }),
    })) })
  }
  return resolved
}

type Turn = { head: number; revision: number; review: ContractReview; model: string; draft: string }

export async function currentReviewDraft(client: PoolClient, keys: string[], turn: Turn, finding: ReviewFinding,
  resolved: Map<string, ReviewFinding>) {
  const draft = readDraft(turn.draft)
  let current = draft
  if (turn.head > turn.revision) {
    const distance = turn.head - turn.revision
    if (distance > resolved.size) return false
    const { rows } = await client.query<{ revision: number; id: string; draft: string | null }>(`
      SELECT revision, request_id AS id, CASE WHEN revision = $6 THEN draft::text END AS draft
      FROM crossclause.contract_revision
      WHERE (organisation_id, project_id, contract_id, created_by) = ($1, $2, $3, $4)
        AND revision > $5 AND revision <= $6 AND proposal_batch
      ORDER BY revision
    `, [...keys, turn.revision, turn.head])
    if (rows.length !== distance || rows.some(row => {
      const sibling = resolved.get(row.id)
      return !sibling || sibling.edits[0].appliedRevision !== row.revision || !independentReviewFindings(sibling, finding)
    })) return false
    const latest = rows.at(-1)?.draft
    if (!latest) return false
    current = readDraft(latest)
  }
  const outline = clauseOutline(draft)
  const latestOutline = current === draft ? outline : clauseOutline(current)
  const intact = finding.evidence.every(({ clause, quote }) => {
    if (!draft.clauses[clause] || !current.clauses[clause]) return false
    const original = excerpt(draft.clauses[clause], outline)
    return original.includes(quote) && (current === draft || original === excerpt(current.clauses[clause], latestOutline))
  }) && finding.edits.every(edit => readClauseProposalPassage(draft, edit.clause, edit)?.quote === edit.original &&
    (current === draft || readClauseProposalPassage(current, edit.clause, edit)?.quote === edit.original))
  return intact && current
}

type RecheckGuard = { created: string; version: number; expires: number }

export async function decideReviewFinding(pool: Pool, scope: ContractScope, input: ReviewDecision,
  guard?: RecheckGuard): Promise<ReviewDecisionResult> {
  if (!documentConversationsEnabled()) return { status: "unavailable" }
  if (!input || typeof input !== "object" || Array.isArray(input) || Object.keys(input).some(key => !decisionKeys.has(key)) ||
      ![input.conversation, input.turn, input.finding].every(identifier) ||
      !Number.isInteger(input.revision) || !contractRevisionNumber(String(input.revision)) ||
      (input.status !== "accepted" && input.status !== "rejected") ||
      (input.reason !== undefined && typeof input.reason !== "string")) return { status: "invalid" }
  const keys = [scope.organisationId, scope.projectId, scope.contractId, scope.actorId]
  if (!keys.every(identifier)) return { status: "unavailable" }
  return withOrganisationWrite<ReviewDecisionResult>(pool, scope, async client => {
    // A combined decision has a separately priced follow-up. Check the grant
    // under the same lock order as model admission before changing any text.
    if (guard) {
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended('organisation-member-revocation:' || $1::uuid::text, 0))",
        [scope.organisationId])
      const authorised = await client.query(`
        SELECT FROM crossclause.project_ai_policy($1, $2)
        WHERE version = $3 AND purposes @> ARRAY['review', 'drafting'] AND fields @> ARRAY['question', 'document']
      `, [scope.organisationId, scope.projectId, guard.version])
      if (!authorised.rowCount) return { status: "stale" }
    }
    const { rows: [turn] } = await client.query<Turn>(`
      SELECT c.head_revision AS head, t.revision, t.contract_review AS review,
        t.model_usage->>'model' AS model, source.draft::text AS draft
      FROM crossclause.contract c
      JOIN crossclause.document_conversation_turn t USING (organisation_id, project_id, contract_id)
      JOIN crossclause.contract_revision source USING (organisation_id, project_id, contract_id, revision)
      WHERE (c.organisation_id, c.project_id, c.contract_id, t.actor_id, t.conversation_id, t.request_id) = ($1, $2, $3, $4, $5, $6)
        AND t.contract_review IS NOT NULL AND t.model_usage->>'model' IS NOT NULL
        AND ($7::text IS NULL OR extract(epoch FROM c.created_at)::text = $7)
        AND crossclause.can_edit_project($1, $2) AND crossclause.can_discuss_contract($1, $2, $3)
      FOR UPDATE OF c
    `, [...keys, input.conversation, input.turn, guard?.created ?? null])
    if (!turn || !validReviewGroups(turn.review, turn.revision)) return { status: "unavailable" }
    const finding = turn.review.findings.find(item => item.id === input.finding.toLowerCase())
    if (!finding?.edits.length) return { status: "unavailable" }
    const decide = prepareClauseProposalDecisions(scope, {
      batchId: finding.id, revision: input.revision,
      choices: finding.edits.map(edit => ({ id: edit.id, status: input.status, reason: input.reason })),
    })
    if (!decide) return { status: "invalid" }
    const resolved = await loadReviewDecisions(client, scope, [{ ...turn, usage: { model: turn.model } }])
    const prior = resolved.get(finding.id)
    if (prior) {
      // A concurrent acceptance must not start another paid recheck.
      if (guard) return { status: "stale" }
      // The decision engine checks the original revision, outcome, author and reason on retry.
      const previous = await decide(client)
      if (previous.status !== "saved") return { status: "stale" }
      const numbers = Object.fromEntries(prior.edits.map(edit => [edit.id, edit.proposalNumber!]))
      return { ...previous, numbers }
    }
    if (input.revision !== turn.head || turn.head < turn.revision ||
        !await currentReviewDraft(client, keys, turn, finding, resolved) ||
        (guard && Date.now() >= guard.expires)) return { status: "stale" }

    // Logical conflicts return a result rather than throwing. Discard every
    // proposal in this group even if only the last one could not be recorded.
    await client.query("SAVEPOINT review_decision")
    const numbers: Record<string, number> = {}
    for (const edit of finding.edits) {
      const record = prepareClauseProposal(scope, {
        id: edit.id, clause: edit.clause, revision: turn.revision, range: edit,
        original: edit.original, replacement: edit.replacement, reason: proposalReason(turn.model, edit),
        expectedEffect: edit.expectedEffect, scenario: "", sources: [],
      })
      const result = record ? await record(client) : { status: "invalid" } as const
      if (result.status !== "saved") {
        await client.query("ROLLBACK TO SAVEPOINT review_decision")
        return { status: result.status === "conflict" ? "stale" : result.status }
      }
      numbers[edit.id] = result.number
    }
    const result = await decide(client)
    if (result.status === "saved") return { ...result, numbers }
    await client.query("ROLLBACK TO SAVEPOINT review_decision")
    return { status: result.status === "conflict" ? "stale" : result.status }
  })
}
