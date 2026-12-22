// SPDX-License-Identifier: AGPL-3.0-only
import { identityUnavailable, renewSession } from "@/server/access-http"
import { getAuthRuntime } from "@/server/auth"
import { reportFailure } from "@/server/diagnostics"

export const runtime = "nodejs"

export async function POST(request: Request) {
  try {
    return await renewSession(getAuthRuntime(), request)
  } catch (error) {
    reportFailure("authentication", error)
    return identityUnavailable()
  }
}
