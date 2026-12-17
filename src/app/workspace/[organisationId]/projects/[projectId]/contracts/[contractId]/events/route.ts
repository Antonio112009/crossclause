// SPDX-License-Identifier: AGPL-3.0-only
import { identityUnavailable } from "@/server/access-http"
import { getAuthRuntime } from "@/server/auth"
import { workingDraftEvents } from "@/server/contract-events"

export const runtime = "nodejs"

export async function GET(request: Request, { params }: {
  params: Promise<{ organisationId: string; projectId: string; contractId: string }>
}) {
  try {
    return await workingDraftEvents(getAuthRuntime(), request, await params)
  } catch {
    return identityUnavailable()
  }
}

export const HEAD = GET
