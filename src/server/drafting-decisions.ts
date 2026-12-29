// SPDX-License-Identifier: AGPL-3.0-only
import type { JSONContent } from "@tiptap/core"
import type { Pool } from "pg"
import { noteText } from "../lib/clause-notes.ts"
import { clauseWithParent } from "../lib/clause-hierarchy.ts"
import { readDraft, type ClauseId } from "../lib/contract.ts"
import { contractDraftingQuestions, draftingQuestions, isDraftingDecisionState, type DraftingDecision, type DraftingDecisionState } from "../lib/drafting-questions.ts"
import { readContract, type ContractScope } from "./contracts.ts"
import { validUuid, withOrganisationRead, withOrganisationWrite } from "./organisations.ts"

type DecisionInput = {
  id: string
  replaces: string | null
  revision: number
  question: string
  state: DraftingDecisionState
  body: string | null
}

export function draftingDecisionRowsSql(scope: "contract" | "directory") {
  const keys = scope === "contract" ? "($1, $2, $3)" : "(c.organisation_id, c.project_id, c.contract_id)"
  const revision = scope === "contract" ? "$4::integer" : "c.head_revision"
  return `
    WITH scoped AS NOT MATERIALIZED (
      SELECT * FROM crossclause.drafting_question_decision
      WHERE (organisation_id, project_id, contract_id) = ${keys}
        AND (${revision} IS NULL OR revision <= ${revision})
    ), current_decisions AS (
      SELECT DISTINCT ON (question_key) * FROM scoped
      ORDER BY question_key, position DESC
    )
    SELECT latest.decision_id AS id, latest.question_key AS question, latest.state, latest.revision,
      latest.clause_id AS clause, latest.body, latest.author_name AS author, latest.recorded_at AS "recordedAt",
      (latest.question_key = 'payment-inspection-no-response' AND latest.state <> 'reopened'
        AND (CASE WHEN period.state = 'answered' THEN lower(period.body) END)
          IS DISTINCT FROM (CASE WHEN previous_period.state = 'answered' THEN lower(previous_period.body) END)
      ) AS "needsReview"
    FROM current_decisions AS latest
    LEFT JOIN current_decisions AS period ON period.question_key = 'payment-inspection-period'
    LEFT JOIN LATERAL (
      SELECT state, body FROM scoped
      WHERE latest.question_key = 'payment-inspection-no-response'
        AND question_key = 'payment-inspection-period' AND position < latest.position
      ORDER BY position DESC LIMIT 1
    ) AS previous_period ON TRUE
    ORDER BY latest.question_key
  `
}

export function listDraftingDecisions(pool: Pool, scope: ContractScope, throughRevision?: number): Promise<DraftingDecision[]> {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<Omit<DraftingDecision, "recordedAt"> & { recordedAt: Date }>(
      draftingDecisionRowsSql("contract"), [scope.organisationId, scope.projectId, scope.contractId, throughRevision ?? null],
    )
    return rows.map(({ recordedAt, ...decision }) => ({ ...decision, recordedAt: recordedAt.toISOString() }))
  })
}

// Each current answer that rationale has not settled, with its clause as saved in the revision it was recorded against.
// The caller compares that wording with the draft, so an edit or its undo is reflected without another request.
export function listUnsettledAnswers(pool: Pool, scope: ContractScope): Promise<Record<string, JSONContent>> {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<{ id: string; clause: ClauseId; body: JSONContent }>(`
      SELECT answer.id, answer.clause, recorded.draft -> 'clauses' -> answer.clause AS body
      FROM (${draftingDecisionRowsSql("contract")}) AS answer
      JOIN crossclause.contract_revision AS recorded
        ON (recorded.organisation_id, recorded.project_id, recorded.contract_id, recorded.revision) = ($1, $2, $3, answer.revision)
      WHERE answer.state = 'answered' AND NOT answer."needsReview" AND (recorded.draft -> 'clauses') ? answer.clause
        AND crossclause.can_edit_project($1, $2)
        AND NOT EXISTS (
          SELECT FROM crossclause.clause_rationale AS entry
          WHERE (entry.organisation_id, entry.project_id, entry.contract_id, entry.decision_question, entry.decision_id)
            = ($1, $2, $3, answer.question, answer.id) AND entry.outcome <> 'superseded'
            AND NOT EXISTS (
              SELECT FROM crossclause.clause_rationale AS later
              WHERE (later.organisation_id, later.project_id, later.contract_id, later.replaces_id)
                = (entry.organisation_id, entry.project_id, entry.contract_id, entry.entry_id)
            )
        )
    `, [scope.organisationId, scope.projectId, scope.contractId, null])
    return Object.fromEntries(rows.map(({ id, clause, body }) => [id, readDraft(JSON.stringify({
      version: 3, order: [clause], clauses: { [clause]: clauseWithParent(body, null) },
    })).clauses[clause]]))
  })
}

// The answer behind a proposal, while it is the latest for a question that still applies to this clause.
export async function readCurrentDraftingAnswer(pool: Pool, scope: ContractScope, clause: ClauseId, answer: { question: string; id: string }) {
  const contract = await readContract(pool, scope)
  if (!contract?.canEdit) return null
  const [question] = draftingQuestions(contractDraftingQuestions(
    contract.starterId, contract.starterVersion, contract.draftingBrief, { deepReview: true },
  ).filter(item => item.id === answer.question), contract.draft, clause)
  if (question?.target !== clause) return null
  const decision = (await listDraftingDecisions(pool, scope)).find(item => item.question === answer.question)
  return decision?.id === answer.id.toLowerCase() && decision.state === "answered" && !decision.needsReview ? decision.body : null
}

export function snapshotDraftingQuestionPrompts(contract: NonNullable<Awaited<ReturnType<typeof readContract>>>) {
  return contract.canEdit ? draftingQuestions(
    contractDraftingQuestions(contract.starterId, contract.starterVersion, contract.draftingBrief, { deepReview: true }),
    contract.draft, contract.draft.order[0],
  ) : undefined
}

export async function readSnapshotDraftingQuestions(pool: Pool, scope: ContractScope, revision: number,
  prompts: ReturnType<typeof snapshotDraftingQuestionPrompts>) {
  if (!prompts) return undefined
  const decisions = prompts.length ? await listDraftingDecisions(pool, scope, revision) : []
  const latest = new Map(decisions.map(decision => [decision.question, decision]))
  const outstanding = prompts.flatMap(question => {
    const decision = latest.get(question.id)
    const status = decision?.needsReview ? "needsReview" : decision?.state ?? "open"
    if ((question.deepReview && !decision) || status === "answered" || status === "inapplicable") return []
    return [{ ...question, status }]
  })
  return { hasPrompts: prompts.length > 0, outstanding }
}

export async function recordDraftingDecision(pool: Pool, scope: ContractScope, input: DecisionInput) {
  const { id, replaces, revision, state, question } = input
  if (!validUuid(id) || (replaces !== null && (!validUuid(replaces) || replaces.toLowerCase() === id.toLowerCase())) ||
    !isDraftingDecisionState(state) || (state === "reopened" && replaces === null) ||
    !Number.isInteger(revision) || revision < 1 || revision > 2_147_483_647) return "unavailable"

  const body = noteText(input.body)
  if (!body && (state === "answered" || state === "inapplicable" || input.body?.trim())) return "invalid"

  const contract = await readContract(pool, scope, revision)
  if (!contract?.canEdit) return "unavailable"
  const selected = contractDraftingQuestions(
    contract.starterId, contract.starterVersion, contract.draftingBrief, { deepReview: true },
  ).find(item => item.id === question)
  if (!selected) return "unavailable"
  const [{ target }] = draftingQuestions([selected], contract.draft, contract.draft.order[0])

  const { organisationId, projectId, contractId, actorId } = scope
  const values = [organisationId, projectId, contractId, question, id, replaces, revision, target ?? null, state, body, actorId]
  return withOrganisationWrite(pool, scope, async client => {
    const written = await client.query(`
      INSERT INTO crossclause.drafting_question_decision (organisation_id, project_id, contract_id, question_key, decision_id,
        replaces_id, revision, clause_id, state, body, recorded_by, author_name)
      SELECT $1::uuid, $2::uuid, $3::uuid, $4, $5::uuid, $6::uuid, $7::integer, $8, $9, $10,
        actor.account_id, actor.display_name
      FROM crossclause.account AS actor
      WHERE actor.account_id = $11 AND crossclause.can_edit_project($1, $2)
        AND ($6::uuid IS NULL OR EXISTS (
          SELECT FROM crossclause.drafting_question_decision
          WHERE (organisation_id, project_id, contract_id, question_key, decision_id) = ($1, $2, $3, $4, $6)
        ))
      ON CONFLICT DO NOTHING
    `, values)
    if (written.rowCount) return "saved"
    const prior = await client.query(`
      SELECT FROM crossclause.drafting_question_decision
      WHERE (organisation_id, project_id, contract_id, question_key, decision_id) = ($1, $2, $3, $4, $5)
        AND replaces_id IS NOT DISTINCT FROM $6::uuid AND revision = $7 AND clause_id IS NOT DISTINCT FROM $8::text
        AND state = $9 AND body IS NOT DISTINCT FROM $10::text AND recorded_by = $11
    `, values)
    return prior.rowCount ? "saved" : "conflict"
  })
}

type DecisionCursor = { question: string; id: string }
type DecisionHistoryFilter = { question?: string; before?: DecisionCursor; entry?: string }

export function isDraftingQuestionKey(value: unknown): value is string {
  return typeof value === "string" && /^[a-z0-9][a-z0-9-]{0,80}$/.test(value)
}

export function readDraftingDecisionHistory(pool: Pool, scope: ContractScope, filter: DecisionHistoryFilter) {
  const pageSize = 20
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<{
      title: string
      starterId: string | null
      starterVersion: number | null
      canEdit: boolean
      event: Omit<DraftingDecision, "needsReview"> | null
    }>(`
      WITH visible_contract AS (
        SELECT organisation_id, project_id, contract_id, title, starter_template_id, starter_template_version
        FROM crossclause.contract
        WHERE (organisation_id, project_id, contract_id) = ($1, $2, $3)
          AND crossclause.has_project_editor_grant(organisation_id, project_id)
      ), cursor AS (
        SELECT decision.position FROM crossclause.drafting_question_decision AS decision
        JOIN visible_contract USING (organisation_id, project_id, contract_id)
        WHERE decision.question_key = $5::text AND decision.decision_id = $6::uuid
          AND ($4::text IS NULL OR decision.question_key = $4)
      )
      SELECT contract.title, contract.starter_template_id AS "starterId",
        contract.starter_template_version AS "starterVersion",
        crossclause.can_edit_project(contract.organisation_id, contract.project_id) AS "canEdit",
        to_jsonb(entry) - 'position' AS event
      FROM visible_contract AS contract
      LEFT JOIN LATERAL (
        SELECT decision_id AS id, question_key AS question, state, revision, clause_id AS clause, body,
          author_name AS author, recorded_at AS "recordedAt", position
        FROM crossclause.drafting_question_decision
        WHERE (organisation_id, project_id, contract_id) =
          (contract.organisation_id, contract.project_id, contract.contract_id)
          AND ($4::text IS NULL OR question_key = $4)
          AND ($6::uuid IS NULL OR position < (SELECT position FROM cursor))
          AND ($8::uuid IS NULL OR decision_id = $8)
        ORDER BY position DESC LIMIT $7
      ) AS entry ON TRUE
      WHERE ($6::uuid IS NULL OR EXISTS (SELECT FROM cursor)) AND ($8::uuid IS NULL OR entry.id IS NOT NULL)
      ORDER BY entry.position DESC
    `, [scope.organisationId, scope.projectId, scope.contractId, filter.question ?? null,
      filter.before?.question ?? null, filter.before?.id ?? null, pageSize + 1, filter.entry ?? null])
    const head = rows[0]
    if (!head) return null
    const entries = rows.slice(0, pageSize).flatMap(({ event }) => event ? [event] : [])
    const last = entries.at(-1)
    return {
      title: head.title, starterId: head.starterId, starterVersion: head.starterVersion, canEdit: head.canEdit, entries,
      older: rows.length > pageSize && last ? { question: last.question, id: last.id } : undefined,
    }
  })
}
