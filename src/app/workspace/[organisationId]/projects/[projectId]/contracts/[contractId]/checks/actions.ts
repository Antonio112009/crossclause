// SPDX-License-Identifier: AGPL-3.0-only
"use server"

import { randomUUID } from "node:crypto"
import { revalidatePath } from "next/cache"
import { getTranslations } from "next-intl/server"
import { writableOrganisationIdentity } from "@/app/_identity"
import { integrityScheduleLimit, type IntegrityRulesVersion } from "@/lib/draft-integrity"
import { validUuid } from "@/server/organisations"
import { cancelIntegrityRun, enqueueIntegrityRun, integrityCheck, retryIntegrityRun } from "@/server/integrity-runs"
import { recordIntegrityAssignment, recordIntegrityDecision } from "@/server/snapshot-integrity"

export async function saveFindingDecision(organisationId: string, projectId: string, contractId: string,
  snapshotId: string, finding: string, id: string, replaces: string | null, rulesVersion: IntegrityRulesVersion, _previous: string | null, form: FormData) {
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity ||
    ![organisationId, projectId, contractId, snapshotId, id].every(validUuid)) return "Could not verify this request."

  const result = await recordIntegrityDecision(identity.runtime.applicationPool, {
    organisationId, projectId, contractId, actorId: identity.actor.id,
  }, { snapshotId, finding, id, replaces, rulesVersion, outcome: form.get("outcome"), reason: form.get("reason") }).catch(() => undefined)
  if (result === "invalid") return "Select a decision and enter a reason."
  if (result === "unavailable") return "This finding requires review access to an active project."
  if (result === "conflict") return "This finding has changed. Reopen the report to review the current decision."
  if (result !== "saved") return "Could not save this decision. Try again."
  revalidatePath(`/workspace/${organisationId}/projects/${projectId}/contracts/${contractId}/checks`)
  return null
}

export async function saveFindingAssignment(organisationId: string, projectId: string, contractId: string,
  snapshotId: string, finding: string, id: string, replaces: string | null, rulesVersion: IntegrityRulesVersion, _previous: string | null, form: FormData) {
  const identity = await writableOrganisationIdentity(organisationId)
  const t = await getTranslations("findingAssignment")
  const assignee = form.get("assignee")
  if (!identity || ![organisationId, projectId, contractId, snapshotId, id].every(validUuid) || typeof assignee !== "string") {
    return t("invalid")
  }
  const result = await recordIntegrityAssignment(identity.runtime.applicationPool, {
    organisationId, projectId, contractId, actorId: identity.actor.id,
  }, { snapshotId, finding, id, replaces, rulesVersion, assigneeId: assignee || null }).catch(() => undefined)
  if (result === "invalid") return t("invalid")
  if (result === "unavailable") return t("unavailable")
  if (result === "conflict") return t("conflict")
  if (result !== "saved") return t("failed")
  revalidatePath(`/workspace/${organisationId}/projects/${projectId}/contracts/${contractId}/checks`)
  return null
}

export async function changeIntegrityRun(organisationId: string, projectId: string, contractId: string,
  snapshotId: string, runId: string, command: "queue" | "cancel" | "retry", _previous: string | null, form: FormData) {
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity ||
    ![organisationId, projectId, contractId, snapshotId, runId].every(validUuid)) return "Could not verify this request."

  const scope = { organisationId, projectId, contractId, actorId: identity.actor.id }
  const pool = identity.runtime.applicationPool
  const checks = (form.get("clauses") === "on" ? integrityCheck.clauses : 0) |
    (form.get("starter") === "on" ? integrityCheck.starter : 0)
  const scheduled = command === "queue" ? form.getAll("schedule") : []
  const scheduleLinks = scheduled.filter((item): item is string => typeof item === "string" && validUuid(item))
  if (scheduleLinks.length !== scheduled.length || scheduleLinks.length > integrityScheduleLimit) {
    return "Select up to " + integrityScheduleLimit + " available linked schedules."
  }
  if (command === "queue" && !checks && !scheduleLinks.length) return "Select at least one check."
  const operations = {
    queue: () => enqueueIntegrityRun(pool, scope, snapshotId, runId, checks, scheduleLinks),
    cancel: () => cancelIntegrityRun(pool, scope, snapshotId, runId),
    retry: () => retryIntegrityRun(pool, scope, snapshotId, runId, randomUUID()),
  }
  const unavailable = {
    queue: scheduleLinks.length ? "The schedule selection is no longer available. Reopen this report to review the current links."
      : "This snapshot requires edit access to an active project.",
    cancel: "This run can no longer be cancelled.",
    retry: "This run can no longer be retried. You can queue new checks on a supported snapshot.",
  }
  const result = await operations[command]()?.catch(() => undefined)
  if (result === undefined) return "Could not update this check run. Try again."
  if (!result) return unavailable[command]
  revalidatePath(`/workspace/${organisationId}/projects/${projectId}/contracts/${contractId}/checks`)
  return null
}
