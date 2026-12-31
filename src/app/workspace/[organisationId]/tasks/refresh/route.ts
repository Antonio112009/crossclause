// SPDX-License-Identifier: AGPL-3.0-only
import { draftWriteIdentity } from "@/app/_identity"
import { documentConversationsEnabled } from "@/server/chat-enabled"
import { unreadAgentAlerts } from "@/server/workspace-notifications"
import { taskSnapshot } from "@/lib/task-centre"
import { validUuid } from "@/server/organisations"
import { readTaskCentre } from "@/server/task-centre"

const headers = { "cache-control": "private, no-store", "x-content-type-options": "nosniff" }

// A restored tab must never start showing the next signed-in user's queue.
export async function POST(request: Request, { params }: { params: Promise<{ organisationId: string }> }) {
  const { organisationId } = await params
  const actorId = request.headers.get("x-crossclause-actor")
  const denied = () => new Response(null, { status: 404, headers })
  if (!actorId || !validUuid(actorId) || !validUuid(organisationId)) return denied()
  const identity = await draftWriteIdentity(organisationId, actorId)
  if (identity.status === "retry") return new Response(null, { status: 503, headers })
  if (identity.status !== "allowed") return denied()
  if (request.headers.get("x-crossclause-view") === "alerts") {
    if (!documentConversationsEnabled()) return denied()
    const alerts = await unreadAgentAlerts(identity.runtime.applicationPool, { actorId, organisationId }).catch(() => null)
    return alerts === null ? new Response(null, { status: 503, headers }) : Response.json({ alerts }, { headers })
  }
  const source = await readTaskCentre(identity.runtime.applicationPool, { actorId, organisationId }).catch(() => undefined)
  if (source === undefined) return new Response(null, { status: 503, headers })
  if (!source) return denied()
  return Response.json(taskSnapshot(source), { headers })
}
