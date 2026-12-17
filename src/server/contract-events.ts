// SPDX-License-Identifier: AGPL-3.0-only
import { setTimeout as delay } from "node:timers/promises"
import { contractRevisionNumber } from "../lib/contract-links.ts"
import { hasConfirmedFactor, readSession, type AuthRuntime } from "./auth.ts"
import { readContractUpdate, type ContractScope } from "./contracts.ts"
import { validUuid } from "./organisations.ts"

const noCache = { "cache-control": "private, no-store" }

export async function workingDraftEvents(runtime: AuthRuntime, request: Request, contract: Omit<ContractScope, "actorId">) {
  const origin = request.headers.get("origin")
  const site = request.headers.get("sec-fetch-site")
  if ((origin && origin !== runtime.origin) || (site && site !== "same-origin" && site !== "none") ||
    !Object.values(contract).every(validUuid)) return new Response(null, { status: 404, headers: noCache })

  const session = await readSession(runtime, request.headers)
  if (!session) return new Response(null, { status: 401, headers: noCache })
  if (!hasConfirmedFactor(session)) return new Response(null, { status: 403, headers: noCache })
  const scope = { ...contract, actorId: session.user.id }
  let latest = contractRevisionNumber(request.headers.get("last-event-id")) ??
    contractRevisionNumber(new URL(request.url).searchParams.get("after")) ?? 0
  const probe = request.method === "HEAD"
  const initial = await readContractUpdate(runtime.applicationPool, scope, probe ? 2_147_483_647 : latest)
  if (!initial) return new Response(null, { status: 404, headers: noCache })
  if (probe) return new Response(null, { status: 204, headers: noCache })

  const encode = new TextEncoder()
  let cancelled = false
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      const event = initial.update
      latest = initial.revision
      controller.enqueue(encode.encode("retry: 1500\n\n"))
      if (event) controller.enqueue(encode.encode(`id: ${event.revision}\nevent: revision\ndata: ${JSON.stringify(event)}\n\n`))
    },
    async pull(controller) {
      try {
        await delay(1500, undefined, { signal: request.signal })
        if (cancelled) return
        const identity = await readSession(runtime, request.headers)
        const current = identity && identity.user.id === scope.actorId && hasConfirmedFactor(identity)
          ? await readContractUpdate(runtime.applicationPool, scope, latest)
          : null
        if (cancelled) return
        if (request.signal.aborted) {
          controller.close()
          return
        }
        if (!current) {
          controller.enqueue(encode.encode("event: unavailable\ndata: {}\n\n"))
          controller.close()
          return
        }
        latest = current.revision
        controller.enqueue(encode.encode(current.update
          ? `id: ${latest}\nevent: revision\ndata: ${JSON.stringify(current.update)}\n\n`
          : ": current\n\n"))
      } catch {
        if (!cancelled) controller.close()
      }
    },
    cancel() { cancelled = true },
  })
  return new Response(body, {
    headers: {
      ...noCache,
      "content-type": "text/event-stream; charset=utf-8",
      "x-accel-buffering": "no",
    },
  })
}
