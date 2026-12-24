// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import type { ClauseId } from "../lib/contract.ts"
import { isClauseId } from "../lib/contract.ts"
import { contractRevisionNumber } from "../lib/contract-links.ts"
import {
  isRationaleOutcome, normaliseRationaleText, rationaleReasonLimit, readRationaleSources,
  type RationaleOutcome, type RationaleResult, type RationaleSource,
} from "../lib/clause-rationale.ts"
import type { ContractScope } from "./contracts.ts"
import { isDraftingQuestionKey } from "./drafting-decisions.ts"
import { validUuid, withOrganisationRead, withOrganisationWrite } from "./organisations.ts"

export type DraftingAnswerReference = { question: string; id: string }

type RationaleEntry = {
  id: string; revision: number; replaces: string | null; replaced: boolean; outcome: RationaleOutcome
  reason: string; sources: RationaleSource[]; author: string; recordedAt: Date
  origin: { number: number; revision: number } | null
  decision: DraftingAnswerReference | null
}
type RationaleInput = {
  id: string; revision: number; clause: ClauseId; replaces: string | null
  outcome: unknown; reason: unknown; sources: RationaleSource[]
  decision?: DraftingAnswerReference
}

const pageSize = 30

export function readClauseRationale(pool: Pool, scope: ContractScope, detail: {
  clause: ClauseId; revision: number; before?: string; entryId?: string; limit?: number
}) {
  const { clause, revision, before, entryId, limit = pageSize } = detail
  return withOrganisationRead(pool, scope, async client => {
    const keys = [scope.organisationId, scope.projectId, scope.contractId, clause, revision]
    const { rows: [state] } = await client.query<{ changed: boolean; missing: number | null }>(`
      SELECT crossclause.saved_clause_changed($1, $2, $3, $5, $4) AS changed,
        CASE WHEN NOT EXISTS (
          SELECT FROM crossclause.clause_rationale AS entry
          WHERE (entry.organisation_id, entry.project_id, entry.contract_id, entry.clause_id, entry.revision)
            = ($1, $2, $3, $4, latest.revision) AND entry.outcome = 'change'
            AND NOT EXISTS (
              SELECT FROM crossclause.clause_rationale AS later
              WHERE (later.organisation_id, later.project_id, later.contract_id, later.replaces_id)
                = (entry.organisation_id, entry.project_id, entry.contract_id, entry.entry_id)
            )
        ) THEN latest.revision END AS missing
      FROM (SELECT crossclause.can_discuss_contract($1, $2, $3) AS allowed) AS access
      LEFT JOIN LATERAL (
        -- The first revision holds the starting text, which is not a change to explain.
        SELECT saved.revision FROM crossclause.contract_revision AS saved
        JOIN crossclause.contract_revision AS previous
          ON (previous.organisation_id, previous.project_id, previous.contract_id, previous.revision)
            = (saved.organisation_id, saved.project_id, saved.contract_id, saved.revision - 1)
        WHERE (saved.organisation_id, saved.project_id, saved.contract_id) = ($1, $2, $3) AND saved.revision <= $5
          AND crossclause.clause_wording(saved.draft -> 'clauses' -> $4) IS DISTINCT FROM
            crossclause.clause_wording(previous.draft -> 'clauses' -> $4)
        ORDER BY saved.revision DESC
        LIMIT 1
      ) AS latest ON true
      WHERE access.allowed
    `, keys)
    if (!state) return null
    const { rows } = await client.query<RationaleEntry>(`
      WITH cursor AS (
        SELECT entry_id, recorded_at FROM crossclause.clause_rationale
        WHERE (organisation_id, project_id, contract_id, clause_id, entry_id) = ($1, $2, $3, $4, $6)
          AND revision <= $5
      )
      SELECT entry.entry_id AS id, entry.revision, entry.replaces_id AS replaces, entry.outcome, entry.reason, entry.sources,
        entry.author_name AS author, entry.recorded_at AS "recordedAt",
        CASE WHEN origin.proposal_number IS NOT NULL
          THEN jsonb_build_object('number', origin.proposal_number, 'revision', origin.base_revision) END AS origin,
        CASE WHEN entry.decision_id IS NOT NULL AND crossclause.has_project_editor_grant($1, $2)
          THEN jsonb_build_object('question', entry.decision_question, 'id', entry.decision_id) END AS decision,
        EXISTS (
          SELECT FROM crossclause.clause_rationale AS later
          WHERE (later.organisation_id, later.project_id, later.contract_id, later.replaces_id)
            = (entry.organisation_id, entry.project_id, entry.contract_id, entry.entry_id)
        ) AS replaced
      FROM crossclause.clause_rationale AS entry
      LEFT JOIN crossclause.clause_proposal_rationale AS origin
        ON (origin.organisation_id, origin.project_id, origin.contract_id, origin.rationale_id)
          = (entry.organisation_id, entry.project_id, entry.contract_id, entry.entry_id)
      WHERE (entry.organisation_id, entry.project_id, entry.contract_id, entry.clause_id) = ($1, $2, $3, $4)
        AND (origin.reviewed_revision IS NULL OR origin.reviewed_revision <= $5)
        AND entry.revision <= $5 AND ($6::uuid IS NULL OR (entry.recorded_at, entry.entry_id) < (SELECT recorded_at, entry_id FROM cursor))
        AND ($8::uuid IS NULL OR (entry.entry_id = $8 AND entry.revision = $5))
      ORDER BY entry.recorded_at DESC, entry.entry_id DESC
      LIMIT $7
    `, [...keys, before ?? null, limit + 1, entryId ?? null])
    const entries = rows.slice(0, limit)
    return { ...state, entries, next: rows.length > limit ? entries.at(-1)?.id : undefined }
  })
}

type RationalePreviewEntry = Pick<RationaleEntry, "id" | "outcome" | "reason" | "sources" | "author" | "recordedAt" | "origin">
export type ClauseRationalePreview = {
  revision: number; present: boolean; explained: boolean; entries: RationalePreviewEntry[]
}
type RationalePreviewRow = Omit<ClauseRationalePreview, "entries"> & {
  clause: ClauseId
  entry: (Omit<RationalePreviewEntry, "recordedAt"> & { recordedAt: string }) | null
}
const previewLimit = 3

export function readComparisonRationale(pool: Pool, scope: ContractScope, earlier: number, later: number, clauses: ClauseId[]) {
  if (earlier >= later || !clauses.length) return Promise.resolve(new Map<ClauseId, ClauseRationalePreview>())
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<RationalePreviewRow>(`
      WITH revisions AS (
        SELECT revision, draft -> 'clauses' AS clauses,
          lag(draft -> 'clauses') OVER (ORDER BY revision) AS previous
        FROM crossclause.contract_revision
        WHERE (organisation_id, project_id, contract_id) = ($1, $2, $3) AND revision BETWEEN $4 AND $5
          AND crossclause.can_discuss_contract($1, $2, $3)
      ), changes AS (
        SELECT DISTINCT ON (id) id AS clause, revision, clauses ? id AS present
        FROM revisions CROSS JOIN unnest($6::text[]) AS targets(id)
        WHERE revision > $4 AND crossclause.clause_wording(clauses -> id) IS DISTINCT FROM crossclause.clause_wording(previous -> id)
        ORDER BY id, revision DESC
      ), current_entries AS (
        SELECT entry.clause_id, entry.entry_id, entry.outcome, entry.reason, entry.sources, entry.author_name, entry.recorded_at,
          CASE WHEN origin.proposal_number IS NOT NULL
            THEN jsonb_build_object('number', origin.proposal_number, 'revision', origin.base_revision) END AS origin
        FROM crossclause.clause_rationale AS entry JOIN changes AS change
          ON (entry.clause_id, entry.revision) = (change.clause, change.revision)
        LEFT JOIN crossclause.clause_proposal_rationale AS origin
        ON (origin.organisation_id, origin.project_id, origin.contract_id, origin.rationale_id)
          = (entry.organisation_id, entry.project_id, entry.contract_id, entry.entry_id)
        WHERE (entry.organisation_id, entry.project_id, entry.contract_id) = ($1, $2, $3)
          AND entry.outcome <> 'superseded'
          AND (origin.reviewed_revision IS NULL OR origin.reviewed_revision <= $5)
          AND NOT EXISTS (
            SELECT FROM crossclause.clause_rationale AS replacement
            WHERE (replacement.organisation_id, replacement.project_id, replacement.contract_id, replacement.replaces_id)
              = (entry.organisation_id, entry.project_id, entry.contract_id, entry.entry_id)
          )
      )
      SELECT change.*, EXISTS (
        SELECT FROM current_entries AS entry WHERE entry.clause_id = change.clause AND entry.outcome = 'change'
      ) AS explained, latest.entry
      FROM changes AS change LEFT JOIN LATERAL (
        SELECT jsonb_build_object('id', entry_id, 'outcome', outcome, 'reason', reason, 'sources', sources,
          'author', author_name, 'recordedAt', recorded_at, 'origin', origin) AS entry, outcome = 'change' AS explains, recorded_at, entry_id
        FROM current_entries WHERE clause_id = change.clause
        ORDER BY (outcome = 'change') DESC, recorded_at DESC, entry_id DESC
        LIMIT $7
      ) AS latest ON true
      ORDER BY change.clause, latest.explains DESC, latest.recorded_at DESC, latest.entry_id DESC
    `, [scope.organisationId, scope.projectId, scope.contractId, earlier, later, clauses, previewLimit])
    const previews = new Map<ClauseId, ClauseRationalePreview>()
    for (const { clause, revision, present, explained, entry } of rows) {
      let preview = previews.get(clause)
      if (!preview) {
        preview = { revision, present, explained, entries: [] }
        previews.set(clause, preview)
      }
      if (entry) preview.entries.push({ ...entry, recordedAt: new Date(entry.recordedAt) })
    }
    return previews
  })
}

export function readRationaleDraftingAnswer(pool: Pool, scope: ContractScope,
  clause: ClauseId, revision: number, decision: DraftingAnswerReference) {
  return withOrganisationRead(pool, scope, async client => {
    const { rows: [answer] } = await client.query<{ body: string }>(`
      SELECT body FROM crossclause.drafting_question_decision
      WHERE (organisation_id, project_id, contract_id, question_key, decision_id, clause_id, revision)
        = ($1, $2, $3, $4, $5, $6, $7) AND state = 'answered'
        AND crossclause.can_edit_project($1, $2)
    `, [scope.organisationId, scope.projectId, scope.contractId, decision.question, decision.id, clause, revision])
    return answer ? { body: answer.body, reason: normaliseRationaleText(answer.body, rationaleReasonLimit) } : null
  })
}

export function recordClauseRationale(pool: Pool, scope: ContractScope, input: RationaleInput): Promise<RationaleResult> {
  const { clause, revision, id, replaces, outcome, decision } = input
  const reason = normaliseRationaleText(input.reason, rationaleReasonLimit)
  const sources = readRationaleSources(input.sources)
  if (!isClauseId(clause) || !contractRevisionNumber(String(revision)) || !validUuid(id) || !isRationaleOutcome(outcome) ||
    !reason || (replaces !== null && (!validUuid(replaces) || id.toLowerCase() === replaces.toLowerCase())) ||
    (outcome === "superseded" && !replaces) || !sources ||
    (decision && (replaces || !isDraftingQuestionKey(decision.question) || !validUuid(decision.id)))) return Promise.resolve("invalid")

  return withOrganisationWrite(pool, scope, async client => {
    const values = [scope.organisationId, scope.projectId, scope.contractId, clause, revision, id, replaces, outcome,
      reason, JSON.stringify(sources), scope.actorId, decision?.question ?? null, decision?.id ?? null]
    const result = await client.query(`
      INSERT INTO crossclause.clause_rationale
        (organisation_id, project_id, contract_id, clause_id, revision, entry_id, replaces_id, outcome, reason, sources,
          author_id, author_name, decision_question, decision_id)
      SELECT $1::uuid, $2::uuid, $3::uuid, $4, $5::integer, $6::uuid, $7::uuid, $8, $9, $10::jsonb,
        actor.account_id, actor.display_name, coalesce($12, original.decision_question), coalesce($13, original.decision_id)
      FROM crossclause.account AS actor
      JOIN crossclause.contract_revision AS saved
        ON (saved.organisation_id, saved.project_id, saved.contract_id, saved.revision) = ($1, $2, $3, $5)
      LEFT JOIN crossclause.clause_rationale AS original
        ON (original.organisation_id, original.project_id, original.contract_id, original.clause_id, original.revision, original.entry_id)
          = ($1, $2, $3, $4, $5, $7)
      WHERE actor.account_id = $11 AND crossclause.can_edit_project($1, $2)
        AND crossclause.can_discuss_contract($1, $2, $3)
        AND (saved.draft -> 'clauses') ? $4
        AND ($8 <> 'change' OR crossclause.saved_clause_changed($1, $2, $3, $5, $4))
        AND ($7::uuid IS NULL OR (original.outcome <> 'superseded'
            AND ($8 = 'superseded' OR original.outcome = $8)
        ))
        AND ($13::uuid IS NULL OR EXISTS (
          SELECT FROM crossclause.drafting_question_decision
          WHERE (organisation_id, project_id, contract_id, question_key, decision_id, clause_id, revision)
            = ($1, $2, $3, $12, $13, $4, $5) AND state = 'answered'
        ))
      ON CONFLICT DO NOTHING
    `, values)
    if (result.rowCount) return "saved"

    const { rows: [prior] } = await client.query<{ exact: boolean; occupied: boolean }>(`
      SELECT coalesce(bool_or(entry_id = $6 AND (clause_id, revision, outcome, reason, sources, author_id)
        = ($4, $5, $8, $9, $10::jsonb, $11) AND replaces_id IS NOT DISTINCT FROM $7::uuid
        AND ($7 IS NOT NULL OR (decision_question IS NOT DISTINCT FROM $12 AND decision_id IS NOT DISTINCT FROM $13))), false) AS exact,
        count(*) > 0 AS occupied
      FROM crossclause.clause_rationale
      WHERE (organisation_id, project_id, contract_id) = ($1, $2, $3) AND
        crossclause.can_edit_project($1, $2) AND
        (entry_id = $6 OR (clause_id, revision, replaces_id) = ($4, $5, $7))
    `, values)
    if (prior.exact) return "saved"
    return prior.occupied ? "conflict" : "unavailable"
  })
}
