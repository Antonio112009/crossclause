// SPDX-License-Identifier: AGPL-3.0-only
import { clauseOutline } from "../lib/clause-hierarchy.ts"
import { referenceQuestion } from "../lib/chat-reference-question.ts"
import { randomUUID } from "node:crypto"
import { createTranslator } from "next-intl"
import type { Pool, PoolClient } from "pg"
import englishMessages from "../i18n/messages/en-GB.json" with { type: "json" }
import russianMessages from "../i18n/messages/ru.json" with { type: "json" }
import { excerpt, isClauseId, readDraft, referenceRelationships, targetClause, targetTitle, type ClauseId, type OrderedDraft } from "../lib/contract.ts"
import type { ChatPassage, CitationRequest, Conversation, ConversationQuestion, ResolvedCitation } from "../lib/document-conversation.ts"
import type { ContractReview } from "../lib/contract-review.ts"
import type { PlanRecord, ReviewPlanRequest } from "../lib/chat-review-plan.ts"
import { planMemoryResult, resolvePlanMemory } from "./plan-memory.ts"
import { localPlanResult } from "./local-plan-result.ts"
import type { LegalResearch } from "../lib/legal-research.ts"
import type { ModelQuestion, ModelUsage } from "../lib/model-chat.ts"
import { commitmentClarification, localStructuralAnswer } from "./local-structural-answer.ts"
import type { ContractScope } from "./contracts.ts"
import { validUuid, withOrganisationRead, withOrganisationWrite } from "./organisations.ts"
import type { AgentEdit } from "../lib/agent-edits.ts"
import { documentConversationsEnabled } from "./chat-enabled.ts"
import { rangeKey, resolveChatQuotes, validChatRanges } from "../lib/chat-quotes.ts"
import { validChatClauses } from "../lib/chat-clauses.ts"
import { localClauseAnswer, localQuoteAnswer } from "./local-quote-answer.ts"
import { loadAgentDecisions, researchReferences } from "./agent-decisions.ts"
import { loadReviewDecisions, validReviewGroups } from "./review-decisions.ts"

export { documentConversationsEnabled }

function keys(scope: ContractScope) {
  return [scope.organisationId, scope.projectId, scope.contractId, scope.actorId]
}

export function isCitationRequest(input: Record<string, unknown>): input is CitationRequest {
  return Object.keys(input).length === 4 && typeof input.id === "string" && validUuid(input.id) &&
    typeof input.conversation === "string" && validUuid(input.conversation) &&
    typeof input.index === "number" && Number.isInteger(input.index) && input.index >= 0 && input.index <= 2_147_483_647 &&
    typeof input.quoteHead === "number" && Number.isInteger(input.quoteHead) && input.quoteHead >= 1 && input.quoteHead <= 2_147_483_647
}

export async function resolveConversationCitation(pool: Pool, scope: ContractScope, input: CitationRequest): Promise<ResolvedCitation | null> {
  if (!documentConversationsEnabled() || !isCitationRequest(input)) return null
  return withOrganisationRead(pool, scope, async client => {
    // A search result may display only part of a conversation. Index into the
    // saved answer itself, never into the filtered list or the latest draft.
    const { rows: [row] } = await client.query<{ draft: string; revision: number; passage: ChatPassage }>(`
      SELECT r.draft::text AS draft, turn.revision, turn.passages -> $7::integer AS passage
      FROM crossclause.document_conversation_turn AS turn
      JOIN crossclause.contract AS active USING (organisation_id, project_id, contract_id)
      JOIN crossclause.contract_revision AS r
        ON (r.organisation_id, r.project_id, r.contract_id, r.revision)
          = (turn.organisation_id, turn.project_id, turn.contract_id, turn.revision)
      WHERE (turn.organisation_id, turn.project_id, turn.contract_id, turn.actor_id, turn.conversation_id, turn.request_id)
        = ($1, $2, $3, $4, $5, $6)
        AND active.head_revision = $8 AND jsonb_array_length(turn.passages) > $7::integer
        AND crossclause.can_edit_project(turn.organisation_id, turn.project_id)
    `, [...keys(scope), input.conversation, input.id, input.index, input.quoteHead])
    if (!row?.passage || row.passage.revision !== row.revision || !isClauseId(row.passage.clause)) return null
    const { clause, revision, range } = row.passage
    const draft = readDraft(row.draft)
    if (range !== undefined) {
      const ranges = [{ ...range, clause }]
      const result = validChatRanges(ranges) && resolveChatQuotes(draft, revision, ranges)
      if (!result) return null
      return { kind: "quote", clause, revision, range, label: result.passages[0].label,
        text: result.quotes[0].text, wordingSize: result.wordingSize }
    }
    const number = clauseOutline(draft).get(clause)?.number
    if (!number) return null
    return { kind: "clause", clause, revision, number: String(number), heading: targetTitle(clause, draft.clauses), total: draft.order.length }
  })
}

type Session = Omit<Conversation, "messages">
type Turn = {
  conversation: string; id: string; question: string; answer: string; revision: number
  clause: string | null; passages: ChatPassage[]; usage: ModelUsage | null; createdAt: Date; edits: AgentEdit[] | null
  research: LegalResearch | null
  review: ContractReview | null
  plan: PlanRecord | null
}

async function sessions(client: PoolClient, scope: ContractScope, only?: string): Promise<Conversation[]> {
  const values = [...keys(scope), only ?? null]
  const { rows } = await client.query<Session>(`
    SELECT conversation_id AS id, name, is_default AS "isDefault"
    FROM crossclause.document_conversation
    WHERE (organisation_id, project_id, contract_id, actor_id) = ($1, $2, $3, $4)
      AND ($5::uuid IS NULL OR conversation_id = $5)
    ORDER BY is_default DESC, created_at, conversation_id
  `, values)
  if (!rows.length) return []
  const { rows: turns } = await client.query<Turn>(`
    SELECT conversation_id AS conversation, request_id AS id, question, answer, passages, clause, revision,
      model_usage AS usage, created_at AS "createdAt", agent_edits AS edits, legal_research AS research, contract_review AS review,
      review_plan AS plan
    FROM crossclause.document_conversation_turn
    WHERE (organisation_id, project_id, contract_id, actor_id) = ($1, $2, $3, $4)
      AND ($5::uuid IS NULL OR conversation_id = $5)
    ORDER BY position
  `, values)
  const edits = turns.flatMap(turn => turn.edits ?? [])
  const resolved = edits.length ? await loadAgentDecisions(client, scope, edits) : []
  const decisions = new Map(resolved.map(edit => [edit.id, edit]))
  const reviewed = await loadReviewDecisions(client, scope, turns)
  const bySession = Map.groupBy(turns, turn => turn.conversation)
  return rows.map(session => ({
    ...session, messages: (bySession.get(session.id) ?? []).flatMap(turn => [
      { id: turn.id, role: "user", text: turn.question },
      { id: turn.id + "-answer", role: "assistant", text: turn.answer, passages: turn.passages,
        ...(turn.plan && { plan: turn.plan }),
        ...(turn.edits && { turnId: turn.id, edits: turn.edits.map(edit => decisions.get(edit.id) ?? edit) }),
        ...(turn.research && { research: turn.research }),
        ...(turn.review && { turnId: turn.id, review: {
          ...turn.review, findings: turn.review.findings.map(finding => reviewed.get(finding.id) ?? finding),
        } }),
        ...(turn.usage && { usage: { ...turn.usage, revision: turn.revision, createdAt: turn.createdAt.toISOString() } }) },
    ]),
  }))
}

export async function recordModelTurn(pool: Pool, scope: ContractScope, input: ModelQuestion, result: {
  id: string; version: number; text: string; usage: ModelUsage; passages: ChatPassage[]
  edits?: AgentEdit[]; research?: LegalResearch; review?: ContractReview
  plan?: PlanRecord; contractCreated?: string
}) {
  if (!documentConversationsEnabled()) return null
  const { research, edits, review } = result
  if (Boolean(review?.attack) !== Boolean(input.attack) || (input.attack && (
    review?.attack?.profile !== input.attack.profile || review.attack.protectedParty !== input.attack.protectedParty ||
    review.attack.opponent !== input.attack.opponent || review.attack.focus !== input.attack.focus
  ))) return null
  if (Boolean(review) !== Boolean(input.consistency) || (review && (
    input.purpose !== "review" || input.field !== "document" || input.clause || input.agent || input.research ||
    input.includeHistory || research || edits || !validReviewGroups(review, input.revision)
  ))) return null
  if (research && (input.purpose !== "drafting" || input.field !== "clause" || !input.clause ||
      !researchReferences(research, research.sources))) return null
  if (edits?.some(edit => (research && edit.clause !== input.clause) || !researchReferences(research, edit.sources))) return null
  return withOrganisationWrite(pool, scope, async client => {
    // Settlement remains valid after withdrawal. Saving the private reply requires the original grant.
    const inserted = await client.query(`
      INSERT INTO crossclause.document_conversation_turn
        (organisation_id, project_id, contract_id, conversation_id, request_id, revision, clause, question, answer,
         passages, model_usage, agent_edits, legal_research, contract_review, review_plan)
      SELECT c.organisation_id, c.project_id, c.contract_id, c.conversation_id, $6, $7, $8, $9, $10,
        $11::jsonb, $12::jsonb, $14::jsonb, $15::jsonb, $16::jsonb, $18::jsonb
      FROM crossclause.document_conversation AS c
      WHERE (c.organisation_id, c.project_id, c.contract_id, c.actor_id, c.conversation_id) = ($1, $2, $3, $4, $5)
        AND crossclause.can_edit_project(c.organisation_id, c.project_id)
        AND (($18::jsonb IS NULL AND $16::jsonb->'task' IS NULL) OR EXISTS (
          SELECT FROM crossclause.contract AS active
          WHERE (active.organisation_id, active.project_id, active.contract_id, active.head_revision) = ($1, $2, $3, $7)
            AND extract(epoch FROM active.created_at)::text = $19
            AND ($16::jsonb->'task' IS NULL OR crossclause.can_discuss_contract($1, $2, $3))
        ))
        AND EXISTS (SELECT FROM crossclause.project_ai_policy($1, $2) WHERE version = $13
          AND ($16::jsonb IS NULL OR ('review' = ANY(purposes) AND fields @> ARRAY['question', 'document']
            AND (NOT $17::boolean OR 'drafting' = ANY(purposes)))))
      ON CONFLICT DO NOTHING
    `, [...keys(scope), input.conversation, result.id, input.revision, input.clause ?? null, input.question.trim(),
      result.text, JSON.stringify(result.passages), JSON.stringify(result.usage), result.version,
      edits ? JSON.stringify(edits) : null, research ? JSON.stringify(research) : null,
      review ? JSON.stringify(review) : null, Boolean(review?.task || review?.findings.some(finding => finding.edits.length > 0)),
      result.plan ? JSON.stringify(result.plan) : null, result.contractCreated ?? null])
    if (!inserted.rowCount) return null
    const [conversation] = await sessions(client, scope, input.conversation)
    return conversation ?? null
  })
}

export async function recordLocalPlanTurn(pool: Pool, scope: ContractScope, request: ReviewPlanRequest, id: string,
  plan: PlanRecord, contractCreated: string, context?: {
    admit?: (client: PoolClient) => Promise<boolean>
    memoryBinding?: string
    receipt?: { version: number; answer?: string; passages?: ChatPassage[] }
  }): Promise<Conversation | null> {
  if (!documentConversationsEnabled()) return null
  const kind = plan.steps[plan.stepIndex]
  const receipt = context?.receipt
  if ((kind === "negotiation" || kind === "simulation") !== Boolean(receipt)) return null
  return withOrganisationWrite(pool, scope, async client => {
    const values = [...keys(scope), request.conversation, request.revision, contractCreated]
    const { rows: [head] } = await client.query<{ draft: string }>(`
      SELECT r.draft::text AS draft
      FROM crossclause.contract AS active
      JOIN crossclause.contract_revision AS r USING (organisation_id, project_id, contract_id)
      JOIN crossclause.document_conversation AS c USING (organisation_id, project_id, contract_id)
      WHERE (c.organisation_id, c.project_id, c.contract_id, c.actor_id, c.conversation_id) = ($1, $2, $3, $4, $5)
        AND r.revision = $6 AND active.head_revision = $6 AND extract(epoch FROM active.created_at)::text = $7
        AND crossclause.can_edit_project($1, $2)
      FOR SHARE OF active
    `, values)
    if (!head) return null
    let result: { answer: string; passages: ChatPassage[]; local?: PlanRecord["local"] }
    if (kind === "memory") {
      const selected = await resolvePlanMemory(client, scope, request.memory, true)
      if (!selected || selected.binding !== context?.memoryBinding) return null
      result = planMemoryResult(readDraft(head.draft), request, selected)
    } else if (receipt) {
      const permission = await client.query(
        "SELECT 1 FROM crossclause.project_ai_policy($1,$2) WHERE version = $3",
        [scope.organisationId, scope.projectId, receipt.version])
      if (!permission.rowCount) return null
      const t = createTranslator({ locale: request.locale, messages: request.locale === "ru" ? russianMessages : englishMessages })
      result = { answer: receipt.answer ?? t("reviewPlan.negotiationReceipt"), passages: receipt.passages ?? [] }
    } else if (kind === "integrity" || kind === "scenarios") {
      result = localPlanResult(readDraft(head.draft), request, kind)
    } else return null
    if (context?.admit && !await context.admit(client)) return null
    const { answer, passages, local } = result
    const saved = await client.query(`
      INSERT INTO crossclause.document_conversation_turn
        (organisation_id, project_id, contract_id, conversation_id, revision, request_id, question, answer, passages, review_plan)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10::jsonb)
      ON CONFLICT DO NOTHING
    `, [...values.slice(0, 3), request.conversation, request.revision, id, request.goal.trim(),
      answer, JSON.stringify(passages), JSON.stringify({ ...plan, local })])
    if (!saved.rowCount) return null
    return (await sessions(client, scope, request.conversation))[0] ?? null
  })
}

async function addConversation(client: PoolClient, scope: ContractScope, id: string, name: string, isDefault: boolean) {
  await client.query(`
    INSERT INTO crossclause.document_conversation (organisation_id, project_id, contract_id, conversation_id, name, is_default)
    SELECT contract.organisation_id, contract.project_id, contract.contract_id, $4, $5, $6
    FROM crossclause.contract AS contract
    WHERE (contract.organisation_id, contract.project_id, contract.contract_id) = ($1, $2, $3)
      AND crossclause.can_edit_project(contract.organisation_id, contract.project_id)
    ON CONFLICT DO NOTHING
  `, [scope.organisationId, scope.projectId, scope.contractId, id, name, isDefault])
}

export function openDocumentConversations(pool: Pool, scope: ContractScope) {
  if (!documentConversationsEnabled()) return Promise.resolve([])
  return withOrganisationWrite(pool, scope, async client => {
    await addConversation(client, scope, randomUUID(), "Agreement conversation", true)
    return sessions(client, scope)
  })
}

export function startDocumentConversation(pool: Pool, scope: ContractScope, id: string, name: string) {
  if (!documentConversationsEnabled() || typeof id !== "string" || typeof name !== "string") return Promise.resolve(null)
  const title = name.trim()
  if (!validUuid(id) || !title || title.length > 100 || /[\p{Cc}\p{Zl}\p{Zp}]/u.test(title)) return Promise.resolve(null)
  return withOrganisationWrite(pool, scope, async client => {
    await addConversation(client, scope, id, title, false)
    const [session] = await sessions(client, scope, id)
    return session && !session.isDefault && session.name === title ? session : null
  })
}

// Only a request without a numbered target can fall back to a pinned clause.
function lookupNumber(question: string) {
  const prefix = /(?<![\p{L}\p{N}])(?:clauses?|пункт(?:а|е|у|ы|ов)?)\s*(?=[\d§#№]|[.+-]\d)|(?=[§#№])/iu.exec(question)
  if (!prefix) return
  const target = question.slice(prefix.index + prefix[0].length).replace(/^[§#№]\s*/u, "")
  const number = /^(\d+(?:\.\d+)*)(?:,?\s+\p{L}[^\p{N}§#№]*)?[.?!]?$/u.exec(target)?.[1]
  return number && number.length <= 120 ? number : "clarify"
}

function localAnswer(draft: OrderedDraft, revision: number, question: string, clause?: ClauseId) {
  const russian = /\p{Script=Cyrillic}/u.test(question)
  const text = russian ? {
    replies: "В сохранённом пункте есть ссылки на эти положения.",
    noLinks: "В сохранённом пункте нет ссылок, ведущих к доступным положениям этой редакции.",
    missing: "Прикрепите пункт или укажите его номер в вопросе.",
    clarify: "Укажите один номер пункта из оглавления, например «§ 1.1».",
    notFound: "В этой сохранённой редакции нет пункта с таким номером.",
    shortened: "Откройте ссылку, чтобы прочитать пункт целиком.",
    guidance: "Я могу показать сохранённый пункт, его внутренние ссылки или результаты структурной проверки.",
  } : {
    replies: "The saved clause links to these passages.",
    noLinks: "The saved clause has no outgoing references with a target in this revision.",
    missing: "Attach a clause or include its number in your question.",
    clarify: "Give one clause number from the outline, such as § 1.1.",
    notFound: "That clause number is absent from the saved revision.",
    shortened: "Open the link to read the complete saved clause.",
    guidance: "I can show the saved clause, its internal references or the results of a structural check.",
  }
  const check = localStructuralAnswer(draft, revision, question, clause)
  if (check) return check
  const outline = clauseOutline(draft)
  const passage = (id: ClauseId): ChatPassage => ({
    clause: id, revision, label: `${outline.get(id)!.number}. ${targetTitle(id, draft.clauses)}`,
  })
  const clarification = commitmentClarification(question, clause ? [passage(clause)] : [])
  if (clarification) return clarification
  if (!clause && referenceQuestion(question) === "reference") {
    return { answer: text.missing, passages: [] }
  }
  const links = /\b(?:links?|references?)\b|ссылк/iu.test(question)
  const wording = /\b(?:show|quote|read)\b|покаж|прочит|цитир/iu.test(question)
  if (links || wording) {
    const number = lookupNumber(question)
    if (number === "clarify") return { answer: text.clarify, passages: [] }
    const requested = number ? outline.values().find(entry => String(entry.number) === number)?.id : clause
    if (!requested) return { answer: number ? text.notFound : text.missing, passages: [] }
    if (links) {
      const ids = [...new Set([...referenceRelationships(draft.clauses[requested]).keys()].map(targetClause))]
        .filter(id => outline.has(id))
      const passages = ids.slice(0, 8).map(passage)
      if (ids.length <= passages.length) return { answer: ids.length ? text.replies : text.noLinks, passages }

      // Preserve the source revision for following every inline reference, including after renumbering.
      const shown = passages.length
      const source = passages.find(item => item.clause === requested) ?? passage(requested)
      source.label += russian ? " · Все ссылки" : " · All links"
      if (!passages.includes(source)) passages.push(source)
      const answer = russian
        ? `Показано ${shown} из ${ids.length} связанных пунктов. Откройте «Все ссылки», чтобы посмотреть остальные в исходном пункте.`
        : `Showing ${shown} of ${ids.length} linked clauses. Open “All links” to follow the remaining references in the source clause.`
      return { answer, passages }
    }
    const title = targetTitle(requested, draft.clauses)
    const letters = Array.from(excerpt(draft.clauses[requested], outline))
    const sample = letters.slice(0, 3500).join("")
    const detail = letters.length > 3500 ? sample + "…\n\n" + text.shortened : sample
    return { answer: title + "\n\n" + detail, passages: [passage(requested)] }
  }
  return { answer: text.guidance, passages: [] }
}

const questionFields = new Set(["conversation", "id", "revision", "text", "clause", "clauses", "quotes", "quoteHead"])

export function isConversationQuestion(input: Record<string, unknown>): input is ConversationQuestion {
  return input !== null && typeof input === "object" && !Array.isArray(input) &&
    Object.keys(input).every(field => questionFields.has(field)) &&
    typeof input.conversation === "string" && typeof input.id === "string" && typeof input.text === "string" &&
    typeof input.revision === "number" &&
    (input.clauses !== undefined ? input.clause === undefined && input.quotes === undefined && validChatClauses(input.clauses) :
      input.quotes !== undefined ? input.clause === undefined && validChatRanges(input.quotes) :
        input.clause === undefined || isClauseId(input.clause)) &&
    (input.quoteHead === undefined ? input.quotes === undefined && input.clauses === undefined :
      (input.clause !== undefined || input.clauses !== undefined || input.quotes !== undefined) && typeof input.quoteHead === "number" &&
      Number.isInteger(input.quoteHead) && input.quoteHead >= input.revision && input.quoteHead <= 2_147_483_647)
}

export async function answerDocumentConversation(pool: Pool, scope: ContractScope, input: ConversationQuestion) {
  if (!documentConversationsEnabled() || !isConversationQuestion(input)) return null
  const { conversation, id, revision, clause, clauses, quotes, quoteHead } = input
  const question = input.text.trim()
  if (![conversation, id].every(validUuid) || !Number.isInteger(revision) || revision < 1 || revision > 2_147_483_647 ||
      !question || question.length > 6000 || question.includes("\0")) return null
  return withOrganisationWrite(pool, scope, async client => {
    const sessionKeys = [...keys(scope), conversation]
    const { rows: [saved] } = await client.query<{ draft: string }>(`
      SELECT r.draft::text AS draft
      FROM crossclause.document_conversation AS session
      JOIN crossclause.contract AS active USING (organisation_id, project_id, contract_id)
      JOIN crossclause.contract_revision AS r
        ON (r.organisation_id, r.project_id, r.contract_id, r.revision)
          = (session.organisation_id, session.project_id, session.contract_id, $6)
      WHERE (session.organisation_id, session.project_id, session.contract_id, session.actor_id, session.conversation_id)
        = ($1, $2, $3, $4, $5)
        AND crossclause.can_edit_project(session.organisation_id, session.project_id)
        AND ($7::integer IS NULL OR active.head_revision = $7)
        ${quoteHead !== undefined ? "FOR SHARE OF active" : ""}
    `, [...sessionKeys, revision, quoteHead ?? null])
    if (!saved) return null
    const draft = readDraft(saved.draft)
    if (clause && !draft.order.includes(clause)) return null
    const result = clauses ? localClauseAnswer(draft, revision, question, clauses) :
      quotes ? localQuoteAnswer(draft, revision, question, quotes) : localAnswer(draft, revision, question, clause)
    if (!result) return null

    const values = [...sessionKeys, id]
    await client.query(`
      INSERT INTO crossclause.document_conversation_turn
        (organisation_id, project_id, contract_id, conversation_id, request_id, revision, clause, question, answer, passages)
      SELECT session.organisation_id, session.project_id, session.contract_id, session.conversation_id,
        $6, $7, $8, $9, $10, $11::jsonb
      FROM crossclause.document_conversation AS session
      WHERE (session.organisation_id, session.project_id, session.contract_id, session.actor_id, session.conversation_id)
        = ($1, $2, $3, $4, $5)
        AND crossclause.can_edit_project(session.organisation_id, session.project_id)
      ON CONFLICT DO NOTHING
    `, [...values, revision, clause ?? null, question, result.answer, JSON.stringify(result.passages)])
    const { rows } = await client.query<Turn>(`
      SELECT revision, clause, question, passages
      FROM crossclause.document_conversation_turn
      WHERE (organisation_id, project_id, contract_id, actor_id, conversation_id, request_id) = ($1, $2, $3, $4, $5, $6)
        AND model_usage IS NULL AND review_plan IS NULL
        AND crossclause.can_edit_project(organisation_id, project_id)
    `, values)
    const stored = rows[0]
    if (stored?.revision !== revision || stored.question !== question || stored.clause !== (clause ?? null)) return null
    // Numbered lookups and integrity checks can cite the same clauses without an attachment.
    const selection = stored.passages.filter(item => item.selection)
    if (selection.length !== (clauses?.length ?? 0) || clauses?.some((id, i) => id !== selection[i].clause)) return null
    const locations = stored.passages.flatMap(({ clause, range }) => range ? [rangeKey({ clause, ...range })] : [])
    if (locations.length !== (quotes?.length ?? 0) || quotes?.some((range, i) => rangeKey(range) !== locations[i])) return null
    const [session] = await sessions(client, scope, conversation)
    return session ?? null
  })
}
