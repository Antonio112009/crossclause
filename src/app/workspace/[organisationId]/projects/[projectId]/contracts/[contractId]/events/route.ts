// SPDX-License-Identifier: AGPL-3.0-only
import { identityUnavailable } from "@/server/access-http"
import { getAuthRuntime } from "@/server/auth"
import { publishDraftCursor, workingDraftEvents } from "@/server/contract-events"

export const runtime = "nodejs"
type ContractParams = { params: Promise<{ organisationId: string; projectId: string; contractId: string }> }

export async function GET(request: Request, { params }: ContractParams) {
  try {
    return await workingDraftEvents(getAuthRuntime(), request, await params)
  } catch {
    return identityUnavailable()
  }
}

export const HEAD = GET

export async function POST(request: Request, { params }: ContractParams) {
  try {
    return await publishDraftCursor(getAuthRuntime(), request, await params)
  } catch {
    return identityUnavailable()
  }
}
