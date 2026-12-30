// SPDX-License-Identifier: AGPL-3.0-only
"use server"

import { writableOrganisationIdentity } from "@/app/_identity"
import type { TestOperation, TestResponse } from "@/lib/contract-tests"
import { runContractTest } from "@/server/contract-tests"
import { validUuid } from "@/server/organisations"

export async function contractTest(
  organisationId: string, projectId: string, contractId: string, editorId: string, operation: TestOperation,
): Promise<TestResponse> {
  if (![organisationId, projectId, contractId].every(id => typeof id === "string" && validUuid(id))) return { status: "denied" }
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity || identity.actor.id !== editorId) return { status: "denied" }
  const scope = { organisationId, projectId, contractId, actorId: identity.actor.id }
  return runContractTest(identity.runtime.applicationPool, scope, identity.runtime.secret, operation)
    .catch(() => operation?.action === "review" && operation.approval !== undefined
      ? { status: "uncertain" as const } : { status: "unavailable" as const })
}
