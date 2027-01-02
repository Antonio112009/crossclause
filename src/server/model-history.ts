// SPDX-License-Identifier: AGPL-3.0-only
import type { PoolClient } from "pg"
import type { AiField } from "../lib/ai-policy.ts"
import { validChatClauses } from "../lib/chat-clauses.ts"
import { resolveChatQuotes, validChatRanges } from "../lib/chat-quotes.ts"
import { readDraft, type OrderedDraft } from "../lib/contract.ts"
import type { ChatPassage } from "../lib/document-conversation.ts"
import type { ModelQuestion, ModelUsage } from "../lib/model-chat.ts"

type PriorTurn = { question: string; answer: string; fields: AiField[] }

type SavedTurn = Pick<PriorTurn, "question" | "answer"> & {
  position: string; revision: number; clause: string | null; passages: ChatPassage[]; usage: ModelUsage
}

function needsCheck({ usage }: SavedTurn) {
  return !usage.quoteScopeChecked && usage.fields.includes("clause") && !usage.fields.includes("document")
}

// A previous wholeSelection flag only accounted for whole clauses, never
// quotes. Check the saved locations against their own immutable revision.
function originalScope({ clause, revision, passages }: SavedTurn, draft?: OrderedDraft) {
  if (!draft || !passages.length || passages.some(item => !item || item.revision !== revision ||
      !draft.order.includes(item.clause))) return null
  if (clause) {
    if (passages.length !== 1 || passages[0].clause !== clause || passages[0].range) return null
    return draft.order.length === 1
  }
  if (passages.every(item => item.selection && !item.range)) {
    if (!validChatClauses(passages.map(item => item.clause))) return null
    return passages.length === draft.order.length
  }
  const ranges = passages.map(item => ({ ...item.range, clause: item.clause }))
  if (passages.some(item => item.selection) || !validChatRanges(ranges)) return null
  return resolveChatQuotes(draft, revision, ranges)?.wholeSelection ?? null
}

export async function modelHistory(client: PoolClient, keys: string[], { purpose, agent }: Pick<ModelQuestion, "purpose" | "agent">,
  permitted: AiField[], routes: readonly string[]) {
  const history: PriorTurn[] = []
  let before: string | null = null
  // Older replies have no parent IDs. In particular, wholeSelection alone
  // used to describe whole clauses only, even on replies to a set of quotes.
  // Read past excluded replies in small batches, bounding legacy rechecks.
  for (let page = 0; page < 4 && history.length < 6; page++) {
    // An empty edit list is still an agent reply. Older drafting follow-ups
    // could have inherited either task, even with the right direct source.
    const { rows }: { rows: SavedTurn[] } = await client.query(`
      SELECT question, answer, position, revision, clause, passages, model_usage AS usage
      FROM crossclause.document_conversation_turn
      WHERE (organisation_id, project_id, contract_id, actor_id, conversation_id) = ($1, $2, $3, $4, $5)
        AND legal_research IS NULL AND contract_review IS NULL AND model_usage IS NOT NULL AND model_usage->>'purpose' = $6
        AND (agent_edits IS NOT NULL) = $10::boolean
        AND ($6 <> 'drafting' OR model_usage @> '{"draftingHistoryChecked":true}'
          OR (NOT (model_usage->'fields' ? 'history') AND coalesce(model_usage->>'historyCount', '0') = '0'))
        AND model_usage->>'route' = ANY($8::text[])
        AND model_usage->'fields' <@ to_jsonb($7::text[])
        AND ($9::bigint IS NULL OR position < $9)
      ORDER BY position DESC LIMIT 6
    `, [...keys, purpose, permitted, routes, before, Boolean(agent)])
    const drafts = new Map<number, OrderedDraft>()
    const revisions = rows.filter(row => needsCheck(row) && !row.usage.fields.includes("history")).map(row => row.revision)
    if (revisions.length) {
      const sources = await client.query<{ revision: number; draft: string }>(`
        SELECT revision, draft::text AS draft FROM crossclause.contract_revision
        WHERE (organisation_id, project_id, contract_id) = ($1, $2, $3) AND revision = ANY($4::integer[])
      `, [...keys.slice(0, 3), revisions])
      for (const source of sources.rows) {
        try { drafts.set(source.revision, readDraft(source.draft)) }
        catch { /* An unreadable source makes its replies ineligible. */ }
      }
    }
    for (const row of rows) {
      const { question, answer, usage } = row
      const fields = [...usage.fields]
      if (needsCheck(row)) {
        const whole = fields.includes("history") || originalScope(row, drafts.get(row.revision))
        if (whole === null) continue
        if (whole) fields.push("document")
      }
      if (fields.every(field => permitted.includes(field))) history.push({ question, answer, fields })
      if (history.length === 6) break
    }
    if (rows.length < 6) break
    before = rows[rows.length - 1].position
  }
  return history.reverse()
}
