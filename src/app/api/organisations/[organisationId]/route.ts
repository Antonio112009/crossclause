// SPDX-License-Identifier: AGPL-3.0-only
import { identityUnavailable, organisationRequest } from "@/server/access-http"
import { getAuthRuntime } from "@/server/auth"
import { reportFailure } from "@/server/diagnostics"

export const runtime = "nodejs"

export async function GET(request: Request, context: { params: Promise<{ organisationId: string }> }) {
  try {
    return await organisationRequest(getAuthRuntime(), request, (await context.params).organisationId)
  } catch (error) {
    reportFailure("request", error)
    return identityUnavailable()
  }
}
