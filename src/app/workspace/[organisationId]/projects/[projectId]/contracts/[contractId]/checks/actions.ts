// SPDX-License-Identifier: AGPL-3.0-only
"use server"

import { randomUUID } from "node:crypto"
import { revalidatePath } from "next/cache"
import { headers } from "next/headers"
import { pageIdentity } from "@/app/_identity"
import { hasConfirmedFactor } from "@/server/auth"
import { validUuid } from "@/server/organisations"
import { cancelIntegrityRun, enqueueIntegrityRun, integrityCheck, retryIntegrityRun } from "@/server/integrity-runs"
import { recordIntegrityDecision } from "@/server/snapshot-integrity"

export async function saveFindingDecision(organisationId: string, projectId: string, contractId: string,
  snapshotId: string, finding: string, id: string, replaces: string | null, _previous: string | null, form: FormData) {
  const identity = await pageIdentity()
  if (!identity?.session || !hasConfirmedFactor(identity.session) || (await headers()).get("origin") !== identity.runtime.origin ||
    ![organisationId, projectId, contractId, snapshotId, id].every(validUuid)) return "Could not verify this request."

  const result = await recordIntegrityDecision(identity.runtime.applicationPool, {
    organisationId, projectId, contractId, actorId: identity.session.user.id,
  }, { snapshotId, finding, id, replaces, outcome: form.get("outcome"), reason: form.get("reason") }).catch(() => undefined)
  if (result === "invalid") return "Select a decision and enter a reason."
  if (result === "unavailable") return "This finding requires review access to an active project."
  if (result === "conflict") return "This finding has changed. Reopen the report to review the current decision."
  if (result !== "saved") return "Could not save this decision. Try again."
  revalidatePath(`/workspace/${organisationId}/projects/${projectId}/contracts/${contractId}/checks`)
  return null
}

export async function changeIntegrityRun(organisationId: string, projectId: string, contractId: string,
  snapshotId: string, runId: string, command: "queue" | "cancel" | "retry", _previous: string | null, form: FormData) {
  const identity = await pageIdentity()
  if (!identity?.session || !hasConfirmedFactor(identity.session) || (await headers()).get("origin") !== identity.runtime.origin ||
    ![organisationId, projectId, contractId, snapshotId, runId].every(validUuid)) return "Could not verify this request."

  const scope = { organisationId, projectId, contractId, actorId: identity.session.user.id }
  const pool = identity.runtime.applicationPool
  const checks = (form.get("clauses") === "on" ? integrityCheck.clauses : 0) |
    (form.get("starter") === "on" ? integrityCheck.starter : 0)
  if (command === "queue" && !checks) return "Select at least one check."
  const operations = {
    queue: () => enqueueIntegrityRun(pool, scope, snapshotId, runId, checks),
    cancel: () => cancelIntegrityRun(pool, scope, snapshotId, runId),
    retry: () => retryIntegrityRun(pool, scope, snapshotId, runId, randomUUID()),
  }
  const unavailable = {
    queue: "This snapshot requires edit access to an active project.",
    cancel: "This run can no longer be cancelled.",
    retry: "This run can no longer be retried. You can queue new checks on a supported snapshot.",
  }
  const result = await operations[command]()?.catch(() => undefined)
  if (result === undefined) return "Could not update this check run. Try again."
  if (!result) return unavailable[command]
  revalidatePath(`/workspace/${organisationId}/projects/${projectId}/contracts/${contractId}/checks`)
  return null
}
