// SPDX-License-Identifier: AGPL-3.0-only
"use server"

import { writableOrganisationIdentity } from "@/app/_identity"
import type { AutomationCommand, AutomationResult } from "@/lib/playbook-automation"
import { managePlaybookAutomation } from "@/server/playbook-automation"
import type { PlaybookBatchRequest, PlaybookBatchResult } from "@/lib/playbook-batch"
import type { RecordTarget } from "@/lib/playbook-dashboard"
import { validUuid } from "@/server/organisations"
import { readAgreementReview, readPlaybookDashboard } from "@/server/playbook-dashboard"
import { runPlaybookBatch } from "@/server/playbook-batch"
import { documentConversationsEnabled } from "@/server/chat-enabled"

async function authorise(organisationId: string, actorId: string) {
  if (!documentConversationsEnabled() || typeof organisationId !== "string" || !validUuid(organisationId)) return null
  const identity = await writableOrganisationIdentity(organisationId)
  return identity && identity.actor.id === actorId ? identity : null
}

export async function refreshPlaybooks(organisationId: string, actorId: string) {
  const runtime = (await authorise(organisationId, actorId))?.runtime
  return runtime ? readPlaybookDashboard(runtime.applicationPool, { organisationId, actorId }, runtime.secret) : null
}

export async function automatePlaybook(organisationId: string, actorId: string,
  command: AutomationCommand): Promise<AutomationResult> {
  const identity = await authorise(organisationId, actorId)
  if (!identity) return { status: "denied" }
  const { runtime, factorConfirmed } = identity
  return managePlaybookAutomation(runtime.applicationPool, { organisationId, actorId }, runtime.secret,
    factorConfirmed, command).catch(() => ({ status: "unavailable" as const }))
}

export async function inspectAgreement(organisationId: string, actorId: string, target: RecordTarget) {
  const runtime = (await authorise(organisationId, actorId))?.runtime
  return runtime ? readAgreementReview(runtime.applicationPool, { organisationId, actorId }, runtime.secret, target) : null
}

export async function checkPlaybooks(organisationId: string, actorId: string,
  request: PlaybookBatchRequest): Promise<PlaybookBatchResult> {
  const identity = await authorise(organisationId, actorId)
  if (!identity) return { status: "blocked", reason: "denied" }
  const { runtime, factorConfirmed } = identity
  return runPlaybookBatch(runtime.applicationPool, { organisationId, actorId }, runtime.secret, request, factorConfirmed)
    .catch(() => ({ status: "blocked" as const, reason: request?.approval === undefined ? "unavailable" as const : "uncertain" as const }))
}
