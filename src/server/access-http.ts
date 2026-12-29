// SPDX-License-Identifier: AGPL-3.0-only
import { authRetrySeconds } from "../lib/auth-retry.ts"
import { attemptSource } from "./auth-attempt-source.ts"
import { extendSession, readSession, type AuthRuntime } from "./auth.ts"
import { reportFailure } from "./diagnostics.ts"
import { organisationSessionAccess } from "./organisation-two-factor.ts"
import { readOrganisation, validUuid } from "./organisations.ts"

const noStore = { "cache-control": "private, no-store" }
const authPaths = new Set([
  "/api/auth/sign-in/email",
  "/api/auth/sign-out",
  "/api/auth/two-factor/enable",
  "/api/auth/two-factor/verify-totp",
  "/api/auth/two-factor/verify-backup-code",
])

function failure(status: number, error: string) {
  return Response.json({ error }, { status, headers: noStore })
}

export function identityUnavailable() {
  return failure(503, "identity_unavailable")
}

export async function readLimitedBody(body: ReadableStream<Uint8Array> | null, limit: number) {
  if (!body) return ""
  const reader = body.getReader()
  const decoder = new TextDecoder("utf-8", { fatal: true })
  let size = 0
  let text = ""
  try {
    while (true) {
      const chunk = await reader.read()
      if (chunk.done) return text + decoder.decode()
      size += chunk.value.byteLength
      if (size > limit) {
        await reader.cancel()
        return undefined
      }
      text += decoder.decode(chunk.value, { stream: true })
    }
  } finally {
    reader.releaseLock()
  }
}

export async function authenticationRequest(runtime: AuthRuntime, request: Request) {
  const path = new URL(request.url).pathname
  if (request.method !== "POST" || !authPaths.has(path)) return failure(404, "not_found")
  if (request.headers.get("origin") !== runtime.origin) {
    return failure(403, "invalid_origin")
  }
  if (request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase() !== "application/json") {
    return failure(415, "json_required")
  }
  let body: string | undefined
  try {
    body = await readLimitedBody(request.body, 8192)
  } catch {
    return failure(400, "invalid_body")
  }
  if (body === undefined) return failure(413, "body_too_large")

  const headers = new Headers(request.headers)
  headers.delete("content-length")
  try {
    headers.set("x-crossclause-auth-source", await attemptSource(runtime, path, request.headers, body))
    const response = await runtime.auth.handler(new Request(request.url, { method: request.method, headers, body }))
    response.headers.set("cache-control", noStore["cache-control"])
    if (response.status === 429) {
      const retryAfter = response.headers.get("retry-after") ?? response.headers.get("x-retry-after")
      response.headers.set("retry-after", String(authRetrySeconds(retryAfter)))
    }
    if (!response.ok || path === "/api/auth/two-factor/enable") return response
    const challenge = path === "/api/auth/sign-in/email" && (await response.json()).twoFactorRedirect === true
    if (!response.bodyUsed) await response.body?.cancel()
    const outputHeaders = new Headers(response.headers)
    outputHeaders.delete("content-length")
    return Response.json(challenge ? { twoFactorRedirect: true } : { ok: true }, { headers: outputHeaders })
  } catch (error) {
    reportFailure("authentication", error)
    return identityUnavailable()
  }
}

export async function renewSession(runtime: AuthRuntime, request: Request) {
  if (request.headers.get("origin") !== runtime.origin) return failure(403, "invalid_origin")
  const renewed = await extendSession(runtime, request.headers)
  if (!renewed.response) return failure(401, "sign_in_required")
  const headers = new Headers(noStore)
  for (const cookie of renewed.headers.getSetCookie()) headers.append("set-cookie", cookie)
  return new Response(null, { status: 204, headers })
}

export async function organisationRequest(runtime: AuthRuntime, request: Request, organisationId: string) {
  try {
    const session = await readSession(runtime, request.headers)
    if (!session) return failure(401, "sign_in_required")
    if (!validUuid(organisationId)) return failure(404, "not_found")
    const access = await organisationSessionAccess(runtime, session, organisationId)
    if (access === "second-factor") return failure(403, "second_factor_required")
    if (access !== "allowed") return failure(404, "not_found")
    const organisation = await readOrganisation(runtime.applicationPool, {
      actorId: session.user.id,
      organisationId,
    })
    if (!organisation) return failure(404, "not_found")
    return Response.json(organisation, { headers: noStore })
  } catch (error) {
    reportFailure("authentication", error)
    return identityUnavailable()
  }
}
