// SPDX-License-Identifier: AGPL-3.0-only
import type { AuthRuntime } from "./auth.ts"
import { readOrganisation } from "./organisations.ts"

const noStore = { "cache-control": "private, no-store" }
const authPaths = new Set([
  "/api/auth/sign-in/email",
  "/api/auth/sign-out",
  "/api/auth/two-factor/enable",
  "/api/auth/two-factor/verify-totp",
  "/api/auth/two-factor/verify-backup-code",
])
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

function failure(status: number, error: string) {
  return Response.json({ error }, { status, headers: noStore })
}

export function identityUnavailable() {
  return failure(503, "identity_unavailable")
}

export async function authenticationRequest(runtime: AuthRuntime, request: Request) {
  const path = new URL(request.url).pathname
  if (request.method !== "POST" || !authPaths.has(path)) return failure(404, "not_found")
  if (request.headers.get("origin") !== runtime.origin) {
    return failure(403, "invalid_origin")
  }
  const headers = new Headers(request.headers)
  // Use one database-backed budget per endpoint until a trusted ingress supplies client identity.
  headers.set("x-crossclause-auth-source", "127.0.0.1")
  try {
    const response = await runtime.auth.handler(new Request(request, { headers }))
    response.headers.set("cache-control", noStore["cache-control"])
    if (!response.ok || path === "/api/auth/two-factor/enable") return response
    const challenge = path === "/api/auth/sign-in/email" && (await response.json()).twoFactorRedirect === true
    if (!response.bodyUsed) await response.body?.cancel()
    const outputHeaders = new Headers(response.headers)
    outputHeaders.delete("content-length")
    return Response.json(challenge ? { twoFactorRedirect: true } : { ok: true }, { headers: outputHeaders })
  } catch {
    return identityUnavailable()
  }
}

export async function organisationRequest(runtime: AuthRuntime, request: Request, organisationId: string) {
  try {
    const session = await runtime.auth.api.getSession({
      headers: request.headers, query: { disableCookieCache: true },
    })
    if (!session) return failure(401, "sign_in_required")
    if (!session.user.twoFactorEnabled) return failure(403, "second_factor_required")
    if (!uuid.test(organisationId)) return failure(404, "not_found")
    const organisation = await readOrganisation(runtime.applicationPool, {
      actorId: session.user.id,
      organisationId,
    })
    if (!organisation) return failure(404, "not_found")
    return Response.json(organisation, { headers: noStore })
  } catch {
    return identityUnavailable()
  }
}
