// SPDX-License-Identifier: AGPL-3.0-only
import type { PoolClient } from "pg"
import type { AgentEdit } from "../lib/agent-edits.ts"
import { prepareClauseProposalDecisions } from "./clause-proposal-decisions.ts"
import { prepareClauseProposal } from "./clause-proposals.ts"
import type { ContractScope } from "./contracts.ts"

type ProposalSet = {
  batch: string
  request: { revision: number }
  edits: AgentEdit[]
  model: string
  created: string
  version: number
}

type Choice = { action: "accept" } | { action: "reject"; reason: string }
type Checks = {
  fields: ["question", "document"] | ["question", "document", "deal"]
  current: (retry: boolean) => Promise<boolean>
}

type Commit = { status: "saved"; revision: number | null; retry: boolean }
  | { status: "denied" | "invalid" | "stale" | "unavailable" }

// The caller verifies the signed set and the decision before opening the
// transaction. Only the displayed proposal fields enter the shared history.
export async function commitReviewSet(client: PoolClient, scope: ContractScope, batch: ProposalSet,
  input: Choice, checks: Checks): Promise<Commit> {
  const { organisationId, projectId, contractId } = scope
  const keys = [organisationId, projectId, contractId]
  const { revision } = batch.request
  const decide = prepareClauseProposalDecisions(scope, {
    batchId: batch.batch, revision, choices: batch.edits.map(({ id }) => input.action === "accept"
      ? { id, status: "accepted" } : { id, status: "rejected", reason: input.reason }),
  })
  if (!decide) return { status: "invalid" }
  // Policy changes and membership revocations take the same lock.
  await client.query("SELECT pg_advisory_xact_lock(hashtextextended('organisation-member-revocation:' || $1::uuid::text, 0))",
    [organisationId])
  const { rows: [head] } = await client.query<{ revision: number }>(`
    SELECT head_revision AS revision FROM crossclause.contract
    WHERE (organisation_id, project_id, contract_id) = ($1, $2, $3)
      AND extract(epoch FROM created_at)::text = $4 AND crossclause.can_edit_project($1, $2)
      AND crossclause.can_discuss_contract($1, $2, $3)
      AND EXISTS (SELECT FROM crossclause.project_ai_policy($1, $2)
        WHERE version = $5 AND purposes @> ARRAY['review', 'drafting'] AND fields @> $6::text[])
    FOR UPDATE
  `, [...keys, batch.created, batch.version, checks.fields])
  if (!head) return { status: "denied" }
  const previous = await client.query(`
    SELECT FROM crossclause.clause_proposal_decision
    WHERE (organisation_id, project_id, contract_id, batch_id) = ($1, $2, $3, $4) LIMIT 1
  `, [...keys, batch.batch])
  const retry = !!previous.rowCount
  if ((!retry && head.revision !== revision) || !await checks.current(retry)) return { status: "stale" }
  // The proposal and decision adapters report logical conflicts as values.
  // Roll back all earlier proposals in that case, including on the last edit.
  await client.query("SAVEPOINT review_set")
  for (const edit of batch.edits) {
    const record = prepareClauseProposal(scope, {
      id: edit.id, revision, clause: edit.clause, range: edit, original: edit.original, replacement: edit.replacement,
      reason: "AI · " + batch.model + " — " + edit.reason, expectedEffect: edit.expectedEffect, scenario: "", sources: [],
    })
    const result = record ? await record(client) : { status: "invalid" } as const
    if (result.status !== "saved") {
      await client.query("ROLLBACK TO SAVEPOINT review_set")
      return { status: result.status === "conflict" ? "stale" : result.status }
    }
  }
  const result = await decide(client)
  if (result.status !== "saved" || result.revision !== (input.action === "accept" ? revision + 1 : null)) {
    await client.query("ROLLBACK TO SAVEPOINT review_set")
    return { status: result.status === "saved" || result.status === "conflict" ? "stale" : result.status }
  }
  return { ...result, retry }
}
