// SPDX-License-Identifier: AGPL-3.0-only
import { writableOrganisationIdentity } from "@/app/_identity"
import { isClauseId } from "@/lib/contract"
import { answerDocumentConversation, documentConversationsEnabled, openDocumentConversations, startDocumentConversation } from "@/server/document-conversations"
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
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity) return new Response(null, { status: 404, headers })
  const scope = { organisationId, projectId, contractId, actorId: identity.actor.id }
  const pool = identity.runtime.applicationPool
  const input = await readInput(request)
  if (!input) return new Response(null, { status: 400, headers })

  try {
    if (input.action === "open") {
      const sessions = await openDocumentConversations(pool, scope)
      return sessions.length ? Response.json(sessions, { headers }) : new Response(null, { status: 404, headers })
    }
    if (typeof input.id !== "string" || !validUuid(input.id)) return new Response(null, { status: 400, headers })
    if (input.action === "start" && typeof input.name === "string") {
      const session = await startDocumentConversation(pool, scope, input.id, input.name)
      return session ? Response.json(session, { headers }) : new Response(null, { status: 404, headers })
    }
    if (input.action === "send" && typeof input.conversation === "string" && typeof input.text === "string" &&
        typeof input.revision === "number" && (input.clause === undefined || isClauseId(input.clause))) {
      const session = await answerDocumentConversation(pool, scope, {
        conversation: input.conversation, id: input.id, text: input.text, revision: input.revision, clause: input.clause,
      })
      return session ? Response.json(session, { headers }) : new Response(null, { status: 404, headers })
    }
    return new Response(null, { status: 400, headers })
  } catch (error) {
    reportFailure("request", error)
    return new Response(null, { status: 503, headers })
  }
}
