// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool, PoolClient } from "pg"
import { relatedClauseIds } from "../lib/clause-impact.ts"
import { validClauseNoteRange, type ClauseNoteRange } from "../lib/clause-notes.ts"
import { proposalExplanationLimit, proposalReplacement, type OpenClauseProposal, type OpenClauseProposals, type ProposalResult } from "../lib/clause-proposals.ts"
import { normaliseRationaleText, readRationaleSources, type RationaleSource } from "../lib/clause-rationale.ts"
import { isClauseId, readClauseProposalPassage, readDraft, type ClauseId } from "../lib/contract.ts"
import { contractRevisionNumber } from "../lib/contract-links.ts"
import type { ContractScope } from "./contracts.ts"
import { validUuid, withOrganisationRead, withOrganisationWrite } from "./organisations.ts"

type ProposalInput = {
  id: string; clause: ClauseId; revision: number; range: ClauseNoteRange; original: string
  replacement: unknown; reason: unknown; expectedEffect: unknown; scenario: unknown
  sources: { reference: unknown; note: unknown }[]
}

type ClauseProposal = {
  id: string; number: number; revision: number; from: number; to: number; original: string; replacement: string
  reason: string; expectedEffect: string; scenario: string | null; sources: RationaleSource[]
  author: string; recordedAt: Date; status: "proposed" | "held" | "accepted" | "rejected" | "withdrawn" | "superseded"
  dispositionReason: string | null; dispositionAuthor: string | null; dispositionAt: Date | null
  successorNumber: number | null; successorRevision: number | null
}

const pageSize = 15

export function readClauseProposals(pool: Pool, scope: ContractScope, detail: { clause: ClauseId; before?: number; focus?: number }) {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<ClauseProposal & { draft: unknown }>(`
      SELECT proposal.proposal_id AS id, proposal.proposal_number AS number, proposal.base_revision AS revision,
        proposal.range_start AS "from", proposal.range_end AS "to", proposal.original_text AS original, proposal.replacement_text AS replacement,
        proposal.reason, proposal.expected_effect AS "expectedEffect", proposal.risk_scenario AS scenario, proposal.sources, proposal.author_name AS author,
        proposal.recorded_at AS "recordedAt", saved.draft, coalesce(decision.status, 'proposed') AS status,
        decision.reason AS "dispositionReason", decision.author_name AS "dispositionAuthor",
        decision.decided_at AS "dispositionAt", successor.proposal_number AS "successorNumber",
        successor.base_revision AS "successorRevision"
      FROM crossclause.clause_change_proposal AS proposal
      JOIN crossclause.contract_revision AS saved
        ON (saved.organisation_id, saved.project_id, saved.contract_id, saved.revision)
          = (proposal.organisation_id, proposal.project_id, proposal.contract_id, proposal.base_revision)
      LEFT JOIN LATERAL (
        SELECT status, reason, author_name, decided_at, successor_id FROM crossclause.clause_proposal_decision AS decision
        WHERE (decision.organisation_id, decision.project_id, decision.contract_id, decision.proposal_id)
          = (proposal.organisation_id, proposal.project_id, proposal.contract_id, proposal.proposal_id)
        ORDER BY decision_order DESC LIMIT 1
      ) AS decision ON true
      LEFT JOIN crossclause.clause_change_proposal AS successor
        ON (successor.organisation_id, successor.project_id, successor.contract_id, successor.proposal_id)
          = (proposal.organisation_id, proposal.project_id, proposal.contract_id, decision.successor_id)
      WHERE (proposal.organisation_id, proposal.project_id, proposal.contract_id, proposal.clause_id) = ($1, $2, $3, $4)
        AND ($5::integer IS NULL OR proposal.proposal_number < $5) AND ($6::integer IS NULL OR proposal.proposal_number = $6)
      ORDER BY proposal.proposal_number DESC LIMIT $7
    `, [scope.organisationId, scope.projectId, scope.contractId, detail.clause, detail.before ?? null, detail.focus ?? null, pageSize + 1])
    const drafts = new Map<number, ReturnType<typeof readDraft>>()
    const entries = rows.slice(0, pageSize).map(({ draft, ...entry }) => {
      let saved = drafts.get(entry.revision)
      if (!saved) {
        saved = readDraft(JSON.stringify(draft))
        drafts.set(entry.revision, saved)
      }
      const passage = readClauseProposalPassage(saved, detail.clause, entry)
      return { ...entry, passage: passage?.quote === entry.original ? passage : null,
        draft: saved, related: relatedClauseIds(saved, detail.clause) }
    })
    return { entries, next: rows.length > pageSize ? entries.at(-1)?.number : undefined }
  })
}

export function readOpenClauseProposals(pool: Pool, scope: ContractScope, detail: {
  clause: ClauseId; revision: number; before: number | null
}): Promise<OpenClauseProposals | null> {
  const { clause, revision, before } = detail
  return withOrganisationRead(pool, scope, async client => {
    const keys = [scope.organisationId, scope.projectId, scope.contractId, clause, revision]
    const { rowCount } = await client.query(`
      SELECT FROM crossclause.contract AS contract
      JOIN crossclause.contract_revision AS current
        ON (current.organisation_id, current.project_id, current.contract_id, current.revision)
          = (contract.organisation_id, contract.project_id, contract.contract_id, contract.head_revision)
      WHERE (contract.organisation_id, contract.project_id, contract.contract_id) = ($1, $2, $3)
        AND current.revision = $5 AND (current.draft -> 'clauses') ? $4
        AND crossclause.can_discuss_contract($1, $2, $3)
    `, keys)
    if (!rowCount) return null
    const { rows } = await client.query<OpenClauseProposal>(`
      SELECT proposal_number AS number, base_revision AS "baseRevision",
        coalesce(decision.status, 'proposed') AS status, original_text AS original, replacement_text AS replacement,
        CASE WHEN NOT EXISTS (
          SELECT FROM crossclause.contract_revision AS intermediate
          WHERE (intermediate.organisation_id, intermediate.project_id, intermediate.contract_id) = ($1, $2, $3)
            AND intermediate.revision > proposal.base_revision AND intermediate.revision <= $5
            AND crossclause.clause_wording(intermediate.draft -> 'clauses' -> $4)
              IS DISTINCT FROM crossclause.clause_wording(base.draft -> 'clauses' -> $4)
        ) THEN jsonb_build_object('from', range_start, 'to', range_end) END AS range
      FROM crossclause.clause_change_proposal AS proposal
      JOIN crossclause.contract_revision AS base
        ON (base.organisation_id, base.project_id, base.contract_id, base.revision)
          = (proposal.organisation_id, proposal.project_id, proposal.contract_id, proposal.base_revision)
      LEFT JOIN LATERAL (
        SELECT status FROM crossclause.clause_proposal_decision AS decision
        WHERE (decision.organisation_id, decision.project_id, decision.contract_id, decision.proposal_id)
          = (proposal.organisation_id, proposal.project_id, proposal.contract_id, proposal.proposal_id)
        ORDER BY decision_order DESC LIMIT 1
      ) AS decision ON true
      WHERE (proposal.organisation_id, proposal.project_id, proposal.contract_id, proposal.clause_id) = ($1, $2, $3, $4)
        AND base_revision <= $5 AND ($6::integer IS NULL OR proposal_number < $6)
        AND (decision.status IS NULL OR decision.status = 'held')
      ORDER BY proposal_number DESC LIMIT $7
    `, [...keys, before, pageSize + 1])
    const entries = rows.slice(0, pageSize)
    return { entries, next: rows.length > pageSize ? entries.at(-1)?.number ?? null : null }
  })
}

export async function recordClauseProposal(pool: Pool, scope: ContractScope, input: ProposalInput): Promise<ProposalResult> {
  const record = prepareClauseProposal(scope, input)
  return record ? withOrganisationWrite(pool, scope, record) : { status: "invalid" }
}

export function prepareClauseProposal(scope: ContractScope, input: ProposalInput) {
  const { clause, revision, id, range, original } = input
  const replacement = proposalReplacement(input.replacement)
  const reason = normaliseRationaleText(input.reason, proposalExplanationLimit)
  const expectedEffect = normaliseRationaleText(input.expectedEffect, proposalExplanationLimit)
  const scenario = normaliseRationaleText(input.scenario, proposalExplanationLimit)
  const sources = readRationaleSources(input.sources)
  if (!validUuid(id) || !isClauseId(clause) || !contractRevisionNumber(String(revision)) ||
    !validClauseNoteRange(range) || !original || !replacement || original === replacement ||
    !reason || !expectedEffect || scenario === null || !sources) return null

  return async (client: PoolClient): Promise<ProposalResult> => {
    const keys = [scope.organisationId, scope.projectId, scope.contractId]
    const lock = await client.query(`
      SELECT FROM crossclause.contract
      WHERE (organisation_id, project_id, contract_id) = ($1, $2, $3)
        AND crossclause.can_edit_project($1, $2) AND crossclause.can_discuss_contract($1, $2, $3)
      FOR UPDATE
    `, keys)
    if (!lock.rowCount) return { status: "unavailable" }

    const { rows: [saved] } = await client.query<{ draft: unknown }>(`
      SELECT draft FROM crossclause.contract_revision
      WHERE (organisation_id, project_id, contract_id, revision) = ($1, $2, $3, $4)
    `, [...keys, revision])
    if (!saved) return { status: "unavailable" }
    const passage = readClauseProposalPassage(readDraft(JSON.stringify(saved.draft)), clause, range)
    if (passage?.quote !== original) return { status: "conflict" }

    const values = [...keys, id, clause, revision, range.from, range.to, original, replacement, reason,
      expectedEffect, scenario || null, JSON.stringify(sources), scope.actorId]
    const { rows: [recorded] } = await client.query<{ id: string; number: number }>(`
      INSERT INTO crossclause.clause_change_proposal
        (organisation_id, project_id, contract_id, proposal_id, proposal_number, clause_id, base_revision,
          range_start, range_end, original_text, replacement_text, reason, expected_effect, risk_scenario,
          sources, author_id, author_name)
      SELECT $1::uuid, $2::uuid, $3::uuid, $4::uuid,
        coalesce((SELECT max(proposal_number) FROM crossclause.clause_change_proposal
          WHERE (organisation_id, project_id, contract_id) = ($1, $2, $3)), 0) + 1,
        $5, $6, $7, $8, $9, $10, $11, $12, $13, $14::jsonb, actor.account_id, actor.display_name
      FROM crossclause.account AS actor
      WHERE actor.account_id = $15
      ON CONFLICT DO NOTHING
      RETURNING proposal_id AS id, proposal_number AS number
    `, values)
    if (recorded) return { status: "saved", ...recorded }

    const { rows: [existing] } = await client.query<{ id: string; number: number; exact: boolean }>(`
      SELECT proposal_id AS id, proposal_number AS number,
        (clause_id, base_revision, range_start, range_end, original_text, replacement_text, reason, expected_effect, sources, author_id)
          = ($5, $6, $7, $8, $9, $10, $11, $12, $14::jsonb, $15)
        AND risk_scenario IS NOT DISTINCT FROM $13::text AS exact
      FROM crossclause.clause_change_proposal
      WHERE (organisation_id, project_id, contract_id, proposal_id) = ($1, $2, $3, $4)
    `, values)
    if (!existing) return { status: "unavailable" }
    return existing.exact ? { status: "saved", id: existing.id, number: existing.number } : { status: "conflict" }
  }
}
