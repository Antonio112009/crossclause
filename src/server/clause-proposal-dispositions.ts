// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import { proposalExplanationLimit } from "../lib/clause-proposals.ts"
import { normaliseRationaleText } from "../lib/clause-rationale.ts"
import { contractRevisionNumber } from "../lib/contract-links.ts"
import type { ContractScope } from "./contracts.ts"
import { validUuid, withOrganisationWrite } from "./organisations.ts"

export type ProposalDispositionResult = "saved" | "invalid" | "conflict" | "unavailable"

export async function disposeClauseProposal(pool: Pool, scope: ContractScope, input: {
  id: string; requestId: string; outcome: unknown; reason: unknown; successor: number | null
}): Promise<ProposalDispositionResult> {
  const { id, requestId, outcome, successor } = input
  const reason = normaliseRationaleText(input.reason, proposalExplanationLimit)
  if (![id, requestId].every(validUuid) || !reason ||
    (outcome !== "withdrawn" && outcome !== "superseded") ||
    (outcome === "withdrawn" ? successor !== null : !contractRevisionNumber(String(successor)))) return "invalid"

  return withOrganisationWrite(pool, scope, async client => {
    const keys = [scope.organisationId, scope.projectId, scope.contractId]
    const { rows: [head] } = await client.query<{ revision: number }>(`
      SELECT head_revision AS revision FROM crossclause.contract
      WHERE (organisation_id, project_id, contract_id) = ($1, $2, $3)
        AND crossclause.can_edit_project($1, $2) AND crossclause.can_discuss_contract($1, $2, $3)
      FOR UPDATE
    `, keys)
    if (!head) return "unavailable"

    const values = [...keys, id, requestId, outcome, reason, successor, scope.actorId]
    const { rows: [previous] } = await client.query<{ exact: boolean }>(`
      SELECT (decision.proposal_id, decision.status, decision.reason, decision.author_id) = ($4::uuid, $6, $7, $9::uuid)
        AND target.proposal_number IS NOT DISTINCT FROM $8::integer AS exact
      FROM crossclause.clause_proposal_decision AS decision
      LEFT JOIN crossclause.clause_change_proposal AS target
        ON (target.organisation_id, target.project_id, target.contract_id, target.proposal_id)
          = (decision.organisation_id, decision.project_id, decision.contract_id, decision.successor_id)
      WHERE (decision.organisation_id, decision.project_id, decision.contract_id, decision.batch_id) = ($1, $2, $3, $5)
    `, values)
    if (previous) return previous.exact ? "saved" : "conflict"

    const recorded = await client.query(`
      INSERT INTO crossclause.clause_proposal_decision
        (organisation_id, project_id, contract_id, proposal_id, batch_id, status, reason, successor_id,
          reviewed_revision, author_id, author_name)
      SELECT $1::uuid, $2::uuid, $3::uuid, original.proposal_id, $5::uuid, $6, $7, target.proposal_id,
        $10, actor.account_id, actor.display_name
      FROM crossclause.clause_change_proposal AS original
      JOIN crossclause.account AS actor ON actor.account_id = $9
      LEFT JOIN crossclause.clause_change_proposal AS target
        ON (target.organisation_id, target.project_id, target.contract_id, target.clause_id)
          = (original.organisation_id, original.project_id, original.contract_id, original.clause_id)
        AND target.proposal_number = $8::integer AND target.proposal_number > original.proposal_number
      WHERE (original.organisation_id, original.project_id, original.contract_id, original.proposal_id) = ($1, $2, $3, $4)
        AND ($8::integer IS NULL OR target.proposal_id IS NOT NULL)
        AND NOT EXISTS (
          SELECT FROM crossclause.clause_proposal_decision AS decision
          WHERE (decision.organisation_id, decision.project_id, decision.contract_id) = ($1, $2, $3)
            AND decision.status <> 'held' AND (decision.proposal_id = original.proposal_id OR decision.proposal_id = target.proposal_id)
        )
      ON CONFLICT DO NOTHING
    `, [...values, head.revision])
    return recorded.rowCount ? "saved" : "conflict"
  })
}
