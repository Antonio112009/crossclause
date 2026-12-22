// SPDX-License-Identifier: AGPL-3.0-only
import { authenticationRequest, identityUnavailable } from "@/server/access-http"
import { getAuthRuntime } from "@/server/auth"
import { reportFailure } from "@/server/diagnostics"

export const runtime = "nodejs"

async function handler(request: Request) {
  try {
    return await authenticationRequest(getAuthRuntime(), request)
  } catch (error) {
    reportFailure("authentication", error)
    return identityUnavailable()
  }
}

export { handler as POST }
