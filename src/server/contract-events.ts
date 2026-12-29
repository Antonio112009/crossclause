// SPDX-License-Identifier: AGPL-3.0-only
import { setTimeout as delay } from "node:timers/promises"
import { contractRevisionNumber } from "../lib/contract-links.ts"
import { validDraftCursor } from "../lib/draft-save.ts"
import { readLimitedBody } from "./access-http.ts"
import { readSession, type AuthRuntime } from "./auth.ts"
import { readContractUpdate, type ContractScope } from "./contracts.ts"
import { joinDraft, recordDraftCursor } from "./draft-presence.ts"
import { organisationSessionAccess } from "./organisation-two-factor.ts"
import { validUuid } from "./organisations.ts"
import { reportFailure } from "./diagnostics.ts"

const noCache = { "cache-control": "private, no-store" }

export async function publishDraftCursor(runtime: AuthRuntime, request: Request, contract: Omit<ContractScope, "actorId">) {
  const reply = (status: number) => new Response(null, { status, headers: noCache })
  const tab = new URL(request.url).searchParams.get("tab")
  if (request.headers.get("origin") !== runtime.origin || !tab || !validUuid(tab) ||
    !Object.values(contract).every(validUuid)) return reply(404)
  if (request.headers.get("content-type")?.split(";", 1)[0].trim() !== "application/json") return reply(415)

  const session = await readSession(runtime, request.headers)
  if (!session) return reply(401)
  if (await organisationSessionAccess(runtime, session, contract.organisationId) !== "allowed") return reply(403)

  let payload: { cursor?: unknown; sequence?: number }
  try {
    const body = await readLimitedBody(request.body, 1024)
    if (body === undefined) return reply(413)
    payload = JSON.parse(body)
  } catch {
    return reply(400)
  }
  const sequence = payload?.sequence
  const cursor = payload?.cursor
  if (typeof sequence !== "number" || !Number.isSafeInteger(sequence) || sequence < 1 ||
    (cursor !== null && !validDraftCursor(cursor))) return reply(400)

  const scope = { ...contract, actorId: session.user.id }
  const current = await readContractUpdate(runtime.applicationPool, scope, 2_147_483_647)
  if (!current?.canEdit) return reply(404)
  if (cursor && cursor.revision !== current.revision) return reply(409)
  return reply(recordDraftCursor(scope, tab, sequence, cursor) ? 204 : 404)
}

export async function workingDraftEvents(runtime: AuthRuntime, request: Request, contract: Omit<ContractScope, "actorId">) {
  const origin = request.headers.get("origin")
  const site = request.headers.get("sec-fetch-site")
  if ((origin && origin !== runtime.origin) || (site && site !== "same-origin" && site !== "none") ||
    !Object.values(contract).every(validUuid)) return new Response(null, { status: 404, headers: noCache })

  const session = await readSession(runtime, request.headers)
  if (!session) return new Response(null, { status: 401, headers: noCache })
  if (await organisationSessionAccess(runtime, session, contract.organisationId) !== "allowed") return new Response(null, { status: 403, headers: noCache })
  const scope = { ...contract, actorId: session.user.id }
  const query = new URL(request.url).searchParams
  // A tab opened by one account must not continue under another.
  const openedBy = query.get("actor")
  if (openedBy && openedBy !== scope.actorId) return new Response(null, { status: 404, headers: noCache })
  let latest = contractRevisionNumber(request.headers.get("last-event-id")) ??
    contractRevisionNumber(query.get("after")) ?? 0
  const probe = request.method === "HEAD"
  const initial = await readContractUpdate(runtime.applicationPool, scope, probe ? 2_147_483_647 : latest)
  if (!initial) return new Response(null, { status: 404, headers: noCache })
  if (probe) return new Response(null, { status: 204, headers: noCache })

  const encode = new TextEncoder()
  const tab = query.get("tab")
  const wantsToEdit = query.get("mode") === "editing"
  const mode = (canEdit: boolean) => canEdit && wantsToEdit ? "editing" : "viewing"
  const presence = tab && validUuid(tab) && !request.signal.aborted
    ? joinDraft(scope, tab, session.user.name, mode(initial.canEdit))
    : undefined
  let lastColleagues: string | undefined
  let lastCanEdit: boolean | undefined
  let lastCanExport: boolean | undefined
  function revisionFrame(current: NonNullable<typeof initial>) {
    let frame = current.update ? `id: ${current.revision}\nevent: revision\ndata: ${JSON.stringify(current.update)}\n\n` : ""
    if (lastCanEdit !== current.canEdit) {
      lastCanEdit = current.canEdit
      frame += `event: editing\ndata: ${current.canEdit}\n\n`
    }
    if (lastCanExport !== current.canExport) {
      lastCanExport = current.canExport
      frame += `event: export-access\ndata: ${current.canExport}\n\n`
    }
    if (presence) {
      const colleagues = JSON.stringify(presence.colleagues())
      if (lastColleagues !== colleagues) {
        lastColleagues = colleagues
        frame += `event: presence\ndata: ${colleagues}\n\n`
      }
    }
    return encode.encode(frame || ": current\n\n")
  }

  let cancelled = false
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      latest = initial.revision
      controller.enqueue(encode.encode("retry: 1500\n\n"))
      controller.enqueue(revisionFrame(initial))
    },
    async pull(controller) {
      try {
        await delay(1500, undefined, { signal: request.signal })
        if (cancelled) return
        const identity = await readSession(runtime, request.headers)
        if (!identity) {
          presence?.close()
          if (cancelled) return
          controller.enqueue(encode.encode("event: signed-out\ndata: {}\n\n"))
          controller.close()
          return
        }
        const current = identity.user.id === scope.actorId && await organisationSessionAccess(runtime, identity, scope.organisationId) === "allowed"
          ? await readContractUpdate(runtime.applicationPool, scope, latest)
          : null
        if (cancelled) return
        if (request.signal.aborted) {
          presence?.close()
          controller.close()
          return
        }
        if (!current) {
          presence?.close()
          controller.enqueue(encode.encode("event: unavailable\ndata: {}\n\n"))
          controller.close()
          return
        }
        latest = current.revision
        presence?.renew(mode(current.canEdit))
        controller.enqueue(revisionFrame(current))
      } catch (error) {
        reportFailure("request", error)
        presence?.close()
        if (!cancelled) controller.close()
      }
    },
    cancel() {
      cancelled = true
      presence?.close()
    },
  })
  return new Response(body, {
    headers: {
      ...noCache,
      "content-type": "text/event-stream; charset=utf-8",
      "x-accel-buffering": "no",
    },
  })
}
