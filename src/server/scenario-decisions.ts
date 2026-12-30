// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool, PoolClient } from "pg"
import { readDraft } from "../lib/contract.ts"
import { prepareExperience } from "../lib/experience-rules.ts"
import { compareScenarios, initialScenarios } from "../lib/scenario-regression.ts"
import type { LocalCheck, SemanticDecision, SemanticDecisionResponse, SemanticResponse } from "../lib/semantic-scenario.ts"
import { exact } from "./agent-suggestions.ts"
import { documentConversationsEnabled } from "./chat-enabled.ts"
import { prepareClauseProposalDecisions } from "./clause-proposal-decisions.ts"
import { prepareClauseProposal } from "./clause-proposals.ts"
import { activeExperienceRule } from "./company-experience.ts"
import { readContractUpdate, type ContractScope } from "./contracts.ts"
import { validUuid, withOrganisationWrite } from "./organisations.ts"
import { readScenarioTicket, type ScenarioBatch } from "./scenario-ticket.ts"
import { replayScenario, validScenarioTarget } from "./semantic-review.ts"

type LocalResult = { before: LocalCheck; after: LocalCheck }

// Use the two stored drafts even on retry. The projected draft is never
// treated as evidence that a change actually made it into the agreement.
async function compareSaved(client: PoolClient, scope: ContractScope, batch: ScenarioBatch): Promise<LocalResult> {
  const { revision, role, target } = batch.request
  const { rows } = await client.query<{ draft: string }>(`
    SELECT draft::text AS draft FROM crossclause.contract_revision
    WHERE (organisation_id, project_id, contract_id) = ($1, $2, $3) AND revision BETWEEN $4 AND $5
    ORDER BY revision
  `, [scope.organisationId, scope.projectId, scope.contractId, revision, revision + 1])
  const failed = { before: "failed", after: "failed" } as const
  if (rows.length !== 2) return failed
  const rule = target.kind === "company" && await activeExperienceRule(client, scope.organisationId, target.id, target.version)
  try {
    const [original, saved] = rows.map(row => readDraft(row.draft))
    if (target.kind === "company") return rule ? {
      before: prepareExperience(original)(rule).status, after: prepareExperience(saved)(rule).status,
    } : failed
    const settings = initialScenarios(revision + 1, role)
    settings.selected = [target.id]
    settings.answers[target.id] = target.answer
    const [finding] = compareScenarios({ revision, draft: original }, { revision: revision + 1, draft: saved }, settings).findings
    return { before: finding.before?.coverage ?? "failed", after: finding.after?.coverage ?? "failed" }
  } catch {
    return failed
  }
}

type Commit = { status: "saved"; revision: number | null; local?: LocalResult; retry: boolean }
  | { status: "denied" | "invalid" | "stale" | "unavailable" }

async function commitBatch(client: PoolClient, scope: ContractScope, batch: ScenarioBatch, input: SemanticDecision): Promise<Commit> {
  const { organisationId, projectId, contractId } = scope
  const keys = [organisationId, projectId, contractId]
  const { target, revision } = batch.request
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
        WHERE version = $5 AND purposes @> ARRAY['review', 'drafting'] AND fields @> ARRAY['question', 'document'])
    FOR UPDATE
  `, [...keys, batch.created, batch.version])
  if (!head) return { status: "denied" }
  if (target.kind === "company") {
    await client.query("SELECT pg_advisory_xact_lock_shared(hashtextextended('company-experience:' || $1::uuid::text, 0))",
      [organisationId])
    if (!await activeExperienceRule(client, organisationId, target.id, target.version)) return { status: "stale" }
  }
  const previous = await client.query(`
    SELECT FROM crossclause.clause_proposal_decision
    WHERE (organisation_id, project_id, contract_id, batch_id) = ($1, $2, $3, $4) LIMIT 1
  `, [...keys, batch.batch])
  const retry = !!previous.rowCount
  if (!retry && head.revision !== revision) return { status: "stale" }
  // The proposal and decision adapters report logical conflicts as values.
  // Roll back all earlier proposals in that case, including on the last edit.
  await client.query("SAVEPOINT scenario_set")
  for (const edit of batch.edits) {
    const record = prepareClauseProposal(scope, {
      id: edit.id, revision, clause: edit.clause, range: edit, original: edit.original, replacement: edit.replacement,
      reason: "AI · " + batch.model + " — " + edit.reason, expectedEffect: edit.expectedEffect, scenario: "", sources: [],
    })
    const result = record ? await record(client) : { status: "invalid" } as const
    if (result.status !== "saved") {
      await client.query("ROLLBACK TO SAVEPOINT scenario_set")
      return { status: result.status === "conflict" ? "stale" : result.status }
    }
  }
  const result = await decide(client)
  if (result.status !== "saved" || result.revision !== (input.action === "accept" ? revision + 1 : null)) {
    await client.query("ROLLBACK TO SAVEPOINT scenario_set")
    return { status: result.status === "saved" || result.status === "conflict" ? "stale" : result.status }
  }
  const local = result.revision ? await compareSaved(client, scope, batch) : undefined
  return { ...result, retry, local }
}

export async function decideScenario(pool: Pool, scope: ContractScope, secret: string,
  input: SemanticDecision): Promise<SemanticDecisionResponse> {
  if (!documentConversationsEnabled() || process.env.CROSSCLAUSE_SEMANTIC_REVIEW !== "1" ||
      ![scope.organisationId, scope.projectId, scope.contractId, scope.actorId].every(id => typeof id === "string" && validUuid(id))) {
    return { status: "denied" }
  }
  if (input?.action === "accept") {
    if (input.replayApproval === undefined ? !exact(input, ["ticket", "action"]) :
        typeof input.replayApproval !== "string" || !input.replayApproval ||
        !exact(input, ["ticket", "action", "replayApproval"])) return { status: "invalid" }
  } else if (input?.action !== "reject" || !exact(input, ["ticket", "action", "reason"]) ||
      typeof input.reason !== "string") return { status: "invalid" }
  const batch = readScenarioTicket(secret, scope, input.ticket)
  if (batch === "expired") return { status: "expired" }
  const approval = input.action === "accept" ? input.replayApproval : undefined
  if (!batch || (approval && approval !== batch.replayApproval)) return { status: "invalid" }
  if (!validScenarioTarget(batch.request.target)) return { status: "stale" }
  const saved = await withOrganisationWrite(pool, scope, client => commitBatch(client, scope, batch, input))
  if (saved.status !== "saved") return saved
  const { revision, local } = saved
  if (!revision) return { status: "saved", revision: null }

  // No external request under the write lock. A lost reply or concurrent
  // retry cannot initiate another review, even if approval was supplied later.
  let replay: SemanticResponse | undefined
  if (approval) replay = saved.retry ? { status: "duplicate" }
    : await replayScenario(pool, scope, secret, batch, approval).catch(() => ({ status: "uncertain" as const }))
  const latest = await readContractUpdate(pool, scope, batch.request.revision).catch(() => null)
  if (!latest?.canEdit || latest.revision !== revision) {
    if (replay?.status === "reviewed") replay = { status: "withheld" }
  }
  return { status: "saved", revision, local, update: latest?.canEdit ? latest.update : undefined, replay }
}
