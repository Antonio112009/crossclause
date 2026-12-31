// SPDX-License-Identifier: AGPL-3.0-only
import { randomUUID } from "node:crypto"
import type { Pool, PoolClient } from "pg"
import { proposalExplanationLimit } from "../lib/clause-proposals.ts"
import { normaliseRationaleText, type RationaleSource } from "../lib/clause-rationale.ts"
import { previewClauseProposalEdits, readDraft, targetTitle, type ClauseProposalEdit, type OrderedDraft } from "../lib/contract.ts"
import { contractRevisionNumber } from "../lib/contract-links.ts"
import { saveContractInTransaction, type ContractScope } from "./contracts.ts"
import { validUuid, withOrganisationRead, withOrganisationWrite } from "./organisations.ts"

const actions = ["accepted", "held", "rejected"] as const
export type ProposalDecision = typeof actions[number]
export type ProposalChoice = { id: string; status: ProposalDecision; reason?: string | null }

type ExistingDecision = ProposalChoice & { revision: number; appliedRevision: number | null; author: string }
type DecisionCandidate = ClauseProposalEdit & {
  id: string; baseRevision: number; title: string; reason: string; expectedEffect: string; sources: RationaleSource[]
  changed: boolean; closed: boolean
}

type Blocked = { status: "unavailable" | "invalid" | "stale" } |
  { status: "conflict"; changed: number[]; overlapping: number[] }
type DecisionReview = {
  status: "ready"
  draft: OrderedDraft
  revision: number
  candidates: DecisionCandidate[]
}
type DecisionResult = Blocked | { status: "saved"; revision: number | null }

function normaliseChoices(values: readonly ProposalChoice[]) {
  if (!values.length || values.length > 30) return null
  const choices = new Map<string, { status: ProposalDecision; reason: string | null }>()
  for (const { id, status, reason } of values) {
    if (!validUuid(id) || choices.has(id.toLowerCase()) || !actions.includes(status)) return null
    const text = normaliseRationaleText(reason ?? "", proposalExplanationLimit)
    if (text === null || (status === "rejected" ? !text : text)) return null
    choices.set(id.toLowerCase(), { status, reason: text || null })
  }
  return choices
}
type ChoiceMap = NonNullable<ReturnType<typeof normaliseChoices>>

async function reviewChoices(client: PoolClient, keys: string[], revision: number, choices: ChoiceMap): Promise<DecisionReview | Blocked> {
  const { rows: [saved] } = await client.query<{ draft: unknown }>(`
    SELECT revision.draft FROM crossclause.contract
    JOIN crossclause.contract_revision AS revision USING (organisation_id, project_id, contract_id)
    WHERE (contract.organisation_id, contract.project_id, contract.contract_id) = ($1, $2, $3)
      AND revision.revision = contract.head_revision AND contract.head_revision = $4
      AND crossclause.can_edit_project($1, $2) AND crossclause.can_discuss_contract($1, $2, $3)
  `, [...keys, revision])
  if (!saved) return { status: "stale" }
  const draft = readDraft(JSON.stringify(saved.draft))
  const { rows } = await client.query<Omit<DecisionCandidate, "title" | "baseClause"> & { baseDraft: unknown }>(`
    SELECT proposal_id AS id, proposal_number AS number, clause_id AS clause, base_revision AS "baseRevision",
      range_start AS "from", range_end AS "to", original_text AS original, replacement_text AS replacement,
      proposal.reason, proposal.expected_effect AS "expectedEffect", proposal.sources, base.draft AS "baseDraft",
      EXISTS (SELECT FROM crossclause.clause_proposal_decision AS decision
        WHERE (decision.organisation_id, decision.project_id, decision.contract_id, decision.proposal_id)
          = (proposal.organisation_id, proposal.project_id, proposal.contract_id, proposal.proposal_id)
          AND decision.status <> 'held') AS closed,
      EXISTS (SELECT FROM crossclause.contract_revision AS intermediate
        WHERE (intermediate.organisation_id, intermediate.project_id, intermediate.contract_id) = ($1, $2, $3)
          AND intermediate.revision > proposal.base_revision AND intermediate.revision <= $4
          AND crossclause.clause_wording(intermediate.draft -> 'clauses' -> proposal.clause_id)
            IS DISTINCT FROM crossclause.clause_wording(base.draft -> 'clauses' -> proposal.clause_id)) AS changed
    FROM crossclause.clause_change_proposal AS proposal
    JOIN crossclause.contract_revision AS base
      ON (base.organisation_id, base.project_id, base.contract_id, base.revision)
        = (proposal.organisation_id, proposal.project_id, proposal.contract_id, proposal.base_revision)
    WHERE (proposal.organisation_id, proposal.project_id, proposal.contract_id) = ($1, $2, $3)
      AND proposal_id = ANY ($5::uuid[]) AND base_revision <= $4
    ORDER BY proposal_number
  `, [...keys, revision, [...choices.keys()]])
  if (rows.length !== choices.size) return { status: "unavailable" }
  const closed = rows.filter(row => row.closed).map(row => row.number)
  if (closed.length) return { status: "conflict", changed: closed, overlapping: [] }

  const bases = new Map<number, OrderedDraft>()
  const candidates = rows.map(({ baseDraft, ...row }) => {
    let source = bases.get(row.baseRevision)
    if (!source) {
      source = readDraft(JSON.stringify(baseDraft))
      bases.set(row.baseRevision, source)
    }
    return { ...row, baseClause: source.clauses[row.clause], title: targetTitle(row.clause,
      draft.clauses[row.clause] ? draft.clauses : source.clauses) }
  })
  const accepted = candidates.filter(candidate => choices.get(candidate.id)?.status === "accepted")
  const changed = accepted.filter(candidate => candidate.changed).map(candidate => candidate.number)
  if (changed.length) return { status: "conflict", changed, overlapping: [] }
  if (!accepted.length) return { status: "ready", draft, revision, candidates }
  const preview = previewClauseProposalEdits(draft, accepted)
  return preview.status === "ready" ? { status: "ready", draft: preview.draft, revision, candidates } : preview
}

export async function reviewClauseProposalChoices(
  pool: Pool, scope: ContractScope, revision: number, values: readonly ProposalChoice[],
) {
  const choices = normaliseChoices(values)
  if (!choices || !contractRevisionNumber(String(revision))) return { status: "invalid" } as const
  const keys = [scope.organisationId, scope.projectId, scope.contractId]
  return withOrganisationRead(pool, scope, client => reviewChoices(client, keys, revision, choices))
}

type DecisionInput = { revision: number; batchId: string; choices: readonly ProposalChoice[] }

export async function decideClauseProposals(pool: Pool, scope: ContractScope, input: DecisionInput): Promise<DecisionResult> {
  const decide = prepareClauseProposalDecisions(scope, input)
  return decide ? withOrganisationWrite(pool, scope, decide) : { status: "invalid" }
}

export function prepareClauseProposalDecisions(scope: ContractScope, input: DecisionInput) {
  const { revision, batchId } = input
  const choices = normaliseChoices(input.choices)
  if (!choices || !validUuid(batchId) || !contractRevisionNumber(String(revision))) return null

  return async (client: PoolClient): Promise<DecisionResult> => {
    const keys = [scope.organisationId, scope.projectId, scope.contractId]
    const lock = await client.query(`
      SELECT FROM crossclause.contract
      WHERE (organisation_id, project_id, contract_id) = ($1, $2, $3)
        AND crossclause.can_edit_project($1, $2) AND crossclause.can_discuss_contract($1, $2, $3)
      FOR UPDATE
    `, keys)
    if (!lock.rowCount) return { status: "unavailable" }

    const { rows: previous } = await client.query<ExistingDecision>(`
      SELECT proposal_id AS id, status, reason, author_id AS author, reviewed_revision AS revision,
        applied_revision AS "appliedRevision"
      FROM crossclause.clause_proposal_decision
      WHERE (organisation_id, project_id, contract_id, batch_id) = ($1, $2, $3, $4)
    `, [...keys, batchId])
    if (previous.length) {
      const exact = previous.length === choices.size && previous.every(row =>
        row.revision === revision && row.author === scope.actorId && choices.get(row.id)?.status === row.status &&
        choices.get(row.id)?.reason === row.reason)
      if (!exact) return { status: "stale" }
      return { status: "saved", revision: previous.find(row => row.appliedRevision !== null)?.appliedRevision ?? null }
    }

    const review = await reviewChoices(client, keys, revision, choices)
    if (review.status !== "ready") return review
    const updatesDraft = [...choices.values()].some(choice => choice.status === "accepted")
    let appliedRevision: number | null = null
    if (updatesDraft) {
      const saved = await saveContractInTransaction(client, scope, { base: revision, requestId: batchId, draft: review.draft },
        { kind: "proposal-batch" })
      if (saved.status !== "saved") return { status: saved.status === "conflict" ? "stale" : "unavailable" }
      appliedRevision = saved.revision
    }

    const decisions = review.candidates.map(candidate => {
      const choice = choices.get(candidate.id)
      if (!choice) throw Error("A proposal decision is missing")
      return { proposal_id: candidate.id, status: choice.status, reason: choice.reason,
        rationale_id: choice.status !== "held" ? randomUUID() : null }
    })
    const recorded = await client.query(`
      WITH choice AS (
        SELECT incoming.*, proposal.clause_id, proposal.base_revision,
          proposal.reason AS proposal_reason, proposal.sources,
          actor.account_id, actor.display_name
        FROM jsonb_to_recordset($8::jsonb) AS incoming(proposal_id uuid, status text, reason text, rationale_id uuid)
        JOIN crossclause.clause_change_proposal AS proposal
          ON (proposal.organisation_id, proposal.project_id, proposal.contract_id, proposal.proposal_id)
            = ($1, $2, $3, incoming.proposal_id)
        JOIN crossclause.account AS actor ON actor.account_id = $7
      ), rationale AS (
        INSERT INTO crossclause.clause_rationale
          (organisation_id, project_id, contract_id, clause_id, revision, entry_id, outcome, reason, sources, author_id, author_name)
        SELECT $1, $2, $3, choice.clause_id,
          CASE WHEN choice.status = 'accepted' THEN $6::integer
            WHEN EXISTS (SELECT FROM crossclause.contract_revision AS reviewed
              WHERE (reviewed.organisation_id, reviewed.project_id, reviewed.contract_id, reviewed.revision) = ($1, $2, $3, $5)
                AND (reviewed.draft -> 'clauses') ? choice.clause_id) THEN $5::integer
            ELSE choice.base_revision END,
          choice.rationale_id, CASE choice.status WHEN 'accepted' THEN 'change' ELSE 'declined' END,
          coalesce(choice.reason, choice.proposal_reason),
          CASE choice.status WHEN 'accepted' THEN choice.sources ELSE '[]'::jsonb END,
          choice.account_id, choice.display_name
        FROM choice WHERE choice.rationale_id IS NOT NULL
        RETURNING entry_id
      )
      INSERT INTO crossclause.clause_proposal_decision
        (organisation_id, project_id, contract_id, batch_id, proposal_id, reviewed_revision, applied_revision,
          rationale_id, status, reason, author_id, author_name)
      SELECT $1, $2, $3, $4, choice.proposal_id, $5, CASE choice.status WHEN 'accepted' THEN $6::integer END,
        choice.rationale_id, choice.status, choice.reason, choice.account_id, choice.display_name
      FROM choice WHERE choice.rationale_id IS NULL OR EXISTS (SELECT FROM rationale WHERE entry_id = choice.rationale_id)
    `, [...keys, batchId, revision, appliedRevision, scope.actorId, JSON.stringify(decisions)])
    if (recorded.rowCount !== decisions.length) throw Error("The confirmed proposal decisions could not all be saved")
    return { status: "saved", revision: appliedRevision }
  }
}
