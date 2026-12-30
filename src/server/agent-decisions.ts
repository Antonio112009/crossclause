// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool, PoolClient } from "pg"
import { adjustedRange, type AgentDecision, type AgentDecisionResult, type AgentEdit } from "../lib/agent-edits.ts"
import { readRationaleSources, type RationaleSource } from "../lib/clause-rationale.ts"
import { readClauseProposalPassage, readDraft } from "../lib/contract.ts"
import { contractRevisionNumber } from "../lib/contract-links.ts"
import { researchTopics, type LegalResearch } from "../lib/legal-research.ts"
import { documentConversationsEnabled } from "./chat-enabled.ts"
import { prepareClauseProposalDecisions } from "./clause-proposal-decisions.ts"
import { prepareClauseProposal } from "./clause-proposals.ts"
import type { ContractScope } from "./contracts.ts"
import { validUuid, withOrganisationWrite } from "./organisations.ts"

type RecordedEdit = Pick<AgentEdit, "id" | "clause" | "original" | "replacement" | "expectedEffect"> & {
  status: "accepted" | "rejected"; number: number; appliedRevision: number | null; reason: string
}

// The private suggestions are immutable. Only a matching, single-proposal decision
// by their author can mark one as decided when a conversation is reopened.
export async function loadAgentDecisions(client: PoolClient, scope: ContractScope, edits: AgentEdit[]): Promise<AgentEdit[]> {
  if (!edits.length) return []
  const { rows } = await client.query<RecordedEdit>(`
    SELECT p.proposal_id AS id, p.proposal_number AS number, p.clause_id AS clause, p.original_text AS original,
      p.replacement_text AS replacement, p.reason, p.expected_effect AS "expectedEffect",
      d.status, d.applied_revision AS "appliedRevision"
    FROM crossclause.clause_change_proposal p
    JOIN crossclause.clause_proposal_decision d USING (organisation_id, project_id, contract_id, proposal_id)
    WHERE (p.organisation_id, p.project_id, p.contract_id, p.author_id) = ($1, $2, $3, $4)
      AND p.proposal_id = ANY($5::uuid[]) AND d.author_id = $4 AND d.batch_id = p.proposal_id
      AND d.status IN ('accepted', 'rejected')
      AND NOT EXISTS (SELECT FROM crossclause.clause_proposal_decision other
        WHERE (other.organisation_id, other.project_id, other.contract_id, other.batch_id) = ($1, $2, $3, d.batch_id)
          AND other.proposal_id <> d.proposal_id)
  `, [scope.organisationId, scope.projectId, scope.contractId, scope.actorId, edits.map(edit => edit.id)])
  const decisions = new Map(rows.map(row => [row.id, row]))
  return edits.map<AgentEdit>(edit => {
    const decision = decisions.get(edit.id)
    if (!decision || decision.clause !== edit.clause || decision.original !== edit.original ||
        decision.replacement !== edit.replacement || decision.expectedEffect !== edit.expectedEffect ||
        !decision.reason.startsWith("AI · ") || !decision.reason.endsWith(" — " + edit.reason)) return { ...edit, status: "pending" }
    return { ...edit, status: decision.status, proposalNumber: decision.number,
      ...(decision.appliedRevision !== null && { appliedRevision: decision.appliedRevision }) }
  })
}

// Resolve only the citations for this edit. Private excerpts, case leads and
// references used solely in the assessment must stay in the author's chat.
export function researchReferences(research: LegalResearch | null | undefined, ids: string[] | undefined): RationaleSource[] | null {
  if (!research) return ids === undefined ? [] : null
  if (!Array.isArray(ids) || !ids.length || new Set(ids).size !== ids.length ||
      !Array.isArray(research.statutes) || !Object.hasOwn(researchTopics, research.topic) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(research.assessment)) return null
  const { act, sections } = researchTopics[research.topic]
  const references: RationaleSource[] = []
  for (const id of ids) {
    const matches = research.statutes.filter(statute => statute?.id === id)
    const statute = matches[0]
    const section = sections.find((_, index) => id === "S" + (index + 1))
    if (!section || matches.length !== 1 || typeof statute.title !== "string" || !statute.title.trim() ||
        statute.url !== `https://www.legislation.gov.uk/ukpga/${act}/section/${section}/${research.assessment}`) return null
    references.push({ reference: statute.url, note: statute.title + " · Preliminary research. Applicability unchecked." })
  }
  return readRationaleSources(references)
}

type Turn = {
  head: number; revision: number; edits: AgentEdit[]; model: string; draft: string; clause: string | null
  research: LegalResearch | null
}
const decisionKeys = new Set(["conversation", "turn", "edit", "revision", "status", "reason"])

export async function decideAgentEdit(pool: Pool, scope: ContractScope, input: AgentDecision): Promise<AgentDecisionResult> {
  if (!documentConversationsEnabled()) return { status: "unavailable" }
  if (!input || typeof input !== "object" || Array.isArray(input) || Object.keys(input).some(key => !decisionKeys.has(key)) ||
      ![input.conversation, input.turn, input.edit].every(id => typeof id === "string" && validUuid(id)) ||
      !Number.isInteger(input.revision) || !contractRevisionNumber(String(input.revision)) ||
      (input.status !== "accepted" && input.status !== "rejected") ||
      (input.reason !== undefined && typeof input.reason !== "string")) return { status: "invalid" }
  const keys = [scope.organisationId, scope.projectId, scope.contractId]
  if (![...keys, scope.actorId].every(validUuid)) return { status: "unavailable" }
  const decide = prepareClauseProposalDecisions(scope, {
    revision: input.revision, batchId: input.edit, choices: [{ id: input.edit, status: input.status, reason: input.reason }],
  })
  if (!decide) return { status: "invalid" }

  return withOrganisationWrite<AgentDecisionResult>(pool, scope, async client => {
    const { rows: [turn] } = await client.query<Turn>(`
      SELECT c.head_revision AS head, t.revision, t.agent_edits AS edits, t.model_usage->>'model' AS model,
        t.clause, t.legal_research AS research, source.draft::text AS draft
      FROM crossclause.contract c
      JOIN crossclause.document_conversation_turn t USING (organisation_id, project_id, contract_id)
      JOIN crossclause.contract_revision source USING (organisation_id, project_id, contract_id, revision)
      WHERE (c.organisation_id, c.project_id, c.contract_id, t.actor_id, t.conversation_id, t.request_id) = ($1, $2, $3, $4, $5, $6)
        AND t.agent_edits IS NOT NULL AND t.model_usage->>'purpose' = 'drafting'
        AND (t.model_usage->>'field' = 'document' OR (t.model_usage->>'field' = 'clause' AND t.clause IS NOT NULL))
        AND t.model_usage->>'model' IS NOT NULL
        AND crossclause.can_edit_project($1, $2) AND crossclause.can_discuss_contract($1, $2, $3)
      FOR UPDATE OF c
    `, [...keys, scope.actorId, input.conversation, input.turn])
    if (!turn) return { status: "unavailable" }
    const edits = await loadAgentDecisions(client, scope, turn.edits)
    const edit = edits.find(candidate => candidate.id === input.edit.toLowerCase())
    if (!edit || (turn.clause !== null && turn.clause !== edit.clause)) return { status: "unavailable" }
    const sources = researchReferences(turn.research, edit.sources)
    if (!sources) return { status: "invalid" }
    if (edit.status !== "pending") {
      // The decision engine checks the original review, actor, outcome and rejection reason on replay.
      if (edit.status !== input.status || !edit.proposalNumber) return { status: "stale" }
      const previous = await decide(client)
      return previous.status === "saved" ? { ...previous, number: edit.proposalNumber } : { status: "stale" }
    }
    if (turn.head !== input.revision || turn.head < turn.revision ||
        readClauseProposalPassage(readDraft(turn.draft), edit.clause, edit)?.quote !== edit.original) return { status: "stale" }

    const accept = input.status === "accepted"
    if (accept && turn.head > turn.revision) {
      // Compare adjacent revisions to catch an edit followed by a revert.
      // Only this reply's already applied replacements may move the selected words.
      const siblings = edits.filter(other => other.clause === edit.clause && other.status === "accepted")
      const changed = await client.query(`
        SELECT FROM crossclause.contract_revision newer
        JOIN crossclause.contract_revision older
          ON (older.organisation_id, older.project_id, older.contract_id, older.revision)
            = (newer.organisation_id, newer.project_id, newer.contract_id, newer.revision - 1)
        WHERE (newer.organisation_id, newer.project_id, newer.contract_id) = ($1, $2, $3)
          AND newer.revision > $4 AND newer.revision <= $5
          AND NOT (newer.proposal_batch AND newer.created_by = $8 AND newer.request_id = ANY($7::uuid[]))
          AND crossclause.clause_wording(newer.draft -> 'clauses' -> $6::text)
            IS DISTINCT FROM crossclause.clause_wording(older.draft -> 'clauses' -> $6::text)
        LIMIT 1
      `, [...keys, turn.revision, turn.head, edit.clause, siblings.map(other => other.id), scope.actorId])
      if (changed.rowCount) return { status: "stale" }
    }
    const record = prepareClauseProposal(scope, {
      id: edit.id, clause: edit.clause, revision: accept ? turn.head : turn.revision,
      range: accept ? adjustedRange(edit, edits) : edit, original: edit.original, replacement: edit.replacement,
      reason: "AI · " + turn.model + " — " + edit.reason, expectedEffect: edit.expectedEffect, scenario: "", sources,
    })
    if (!record) return { status: "invalid" }

    // A logical conflict returns a status rather than throwing. Do not leave an open team proposal behind.
    await client.query("SAVEPOINT agent_decision")
    const proposal = await record(client)
    if (proposal.status !== "saved") {
      await client.query("ROLLBACK TO SAVEPOINT agent_decision")
      return { status: proposal.status === "conflict" ? "stale" : proposal.status }
    }
    const result = await decide(client)
    if (result.status === "saved") return { ...result, number: proposal.number }
    await client.query("ROLLBACK TO SAVEPOINT agent_decision")
    return { status: result.status === "conflict" ? "stale" : result.status }
  })
}
