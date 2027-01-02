// SPDX-License-Identifier: AGPL-3.0-only
import { writableOrganisationIdentity } from "@/app/_identity"
import { getTranslations } from "next-intl/server"
import { draftingQuestionCopy } from "@/lib/drafting-questions"
import { chatActivity, chatQuestions, isActivityRequest, isChatRecordRequest } from "@/server/chat-activity"
import { chatRules } from "@/server/chat-rules"
import { chatFacts } from "@/server/chat-facts"
import { chatSchedules, isScheduleLookup } from "@/server/chat-schedules"
import { chatWording, isWordingRequest } from "@/server/chat-wording"
import {
  answerDocumentConversation, documentConversationsEnabled, isConversationQuestion, openDocumentConversations, startDocumentConversation,
  isCitationRequest, resolveConversationCitation,
} from "@/server/document-conversations"
import { validUuid } from "@/server/organisations"
import { reportFailure } from "@/server/diagnostics"

const headers = { "cache-control": "private, no-store", "x-content-type-options": "nosniff" }
const bodyLimit = 40_000

async function readInput(request: Request) {
  if (request.headers.get("content-type")?.split(";", 1)[0] !== "application/json") return null
  const reader = request.body?.getReader()
  if (!reader) return null
  const decoder = new TextDecoder("utf-8", { fatal: true })
  let size = 0
  let text = ""
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > bodyLimit) {
        await reader.cancel()
        return null
      }
      text += decoder.decode(value, { stream: true })
    }
    const input: unknown = JSON.parse(text + decoder.decode())
    return typeof input === "object" && input !== null && !Array.isArray(input) ? input as Record<string, unknown> : null
  } catch {
    return null
  } finally {
    reader.releaseLock()
  }
}

export async function POST(request: Request, { params }: {
  params: Promise<{ organisationId: string; projectId: string; contractId: string }>
}) {
  const { organisationId, projectId, contractId } = await params
  if (!documentConversationsEnabled() || ![organisationId, projectId, contractId].every(validUuid)) {
    return new Response(null, { status: 404, headers })
  }
  if (new URL(request.url).search) return new Response(null, { status: 400, headers })
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity) return new Response(null, { status: 404, headers })
  const scope = { organisationId, projectId, contractId, actorId: identity.actor.id }
  const pool = identity.runtime.applicationPool
  const input = await readInput(request)
  if (!input) return new Response(null, { status: 400, headers })
  const { action, ...payload } = input

  try {
    if (action === "open" && Object.keys(payload).length === 0) {
      const sessions = await openDocumentConversations(pool, scope)
      return sessions.length ? Response.json(sessions, { headers }) : new Response(null, { status: 404, headers })
    }
    if (action === "activity" && isActivityRequest(payload)) {
      const result = await chatActivity(pool, scope, payload)
      return result ? Response.json(result, { headers }) : new Response(null, { status: 404, headers })
    }
    if (action === "schedules" && isScheduleLookup(payload)) {
      const result = await chatSchedules(pool, scope, payload)
      return result ? Response.json(result, { headers }) : new Response(null, { status: 404, headers })
    }
    if ((action === "rules" || action === "facts") && isChatRecordRequest(payload)) {
      const result = await (action === "rules" ? chatRules : chatFacts)(pool, scope, payload)
      return result ? Response.json(result, { headers }) : new Response(null, { status: 404, headers })
    }
    if (action === "wording" && isWordingRequest(payload)) {
      const result = await chatWording(pool, scope, payload)
      return result ? Response.json(result, { headers }) : new Response(null, { status: 404, headers })
    }
    if (action === "questions" && isActivityRequest(payload)) {
      const [t, catalogue] = await Promise.all([getTranslations("draftingDecisions"), getTranslations("questionCatalogue")])
      const result = await chatQuestions(pool, scope, payload, question => draftingQuestionCopy(question, "text", t, catalogue))
      return result ? Response.json(result, { headers }) : new Response(null, { status: 404, headers })
    }
    if (typeof payload.id !== "string" || !validUuid(payload.id)) return new Response(null, { status: 400, headers })
    if (action === "start" && typeof payload.name === "string" && Object.keys(payload).every(key => key === "id" || key === "name")) {
      const session = await startDocumentConversation(pool, scope, payload.id, payload.name)
      return session ? Response.json(session, { headers }) : new Response(null, { status: 404, headers })
    }
    if (action === "citation" && isCitationRequest(payload)) {
      const citation = await resolveConversationCitation(pool, scope, payload)
      return citation ? Response.json(citation, { headers }) : new Response(null, { status: 404, headers })
    }
    if (action === "send" && isConversationQuestion(payload)) {
      const session = await answerDocumentConversation(pool, scope, payload)
      return session ? Response.json(session, { headers }) : new Response(null, { status: 404, headers })
    }
    return new Response(null, { status: 400, headers })
  } catch (error) {
    reportFailure("request", error)
    return new Response(null, { status: 503, headers })
  }
}
