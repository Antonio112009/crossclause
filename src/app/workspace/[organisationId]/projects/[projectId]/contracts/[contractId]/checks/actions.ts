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
  const t = await getTranslations("integrityActions")
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity ||
    ![organisationId, projectId, contractId, snapshotId, id].every(validUuid)) return t("unverified")

  const result = await recordIntegrityDecision(identity.runtime.applicationPool, {
    organisationId, projectId, contractId, actorId: identity.actor.id,
  }, { snapshotId, finding, id, replaces, rulesVersion, outcome: form.get("outcome"), reason: form.get("reason") }).catch(() => undefined)
  if (result === "invalid") return t("decision.invalid")
  if (result === "unavailable") return t("decision.unavailable")
  if (result === "conflict") return t("decision.conflict")
  if (result !== "saved") return t("decision.failed")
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
  const t = await getTranslations("integrityActions")
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity ||
    ![organisationId, projectId, contractId, snapshotId, runId].every(validUuid)) return t("unverified")

  const scope = { organisationId, projectId, contractId, actorId: identity.actor.id }
  const pool = identity.runtime.applicationPool
  const checks = (form.get("clauses") === "on" ? integrityCheck.clauses : 0) |
    (form.get("starter") === "on" ? integrityCheck.starter : 0)
  const scheduled = command === "queue" ? form.getAll("schedule") : []
  const scheduleLinks = scheduled.filter((item): item is string => typeof item === "string" && validUuid(item))
  if (scheduleLinks.length !== scheduled.length || scheduleLinks.length > integrityScheduleLimit) {
    return t("run.tooManySchedules", { limit: integrityScheduleLimit })
  }
  if (command === "queue" && !checks && !scheduleLinks.length) return t("run.noChecks")
  const operations = {
    queue: () => enqueueIntegrityRun(pool, scope, snapshotId, runId, checks, scheduleLinks),
    cancel: () => cancelIntegrityRun(pool, scope, snapshotId, runId),
    retry: () => retryIntegrityRun(pool, scope, snapshotId, runId, randomUUID()),
  }
  const unavailable = {
    queue: scheduleLinks.length ? "run.schedulesChanged" : "run.queueUnavailable",
    cancel: "run.cancelUnavailable",
    retry: "run.retryUnavailable",
  }
  const result = await operations[command]()?.catch(() => undefined)
  if (result === undefined) return t("run.failed")
  if (!result) return t(unavailable[command])
  revalidatePath(`/workspace/${organisationId}/projects/${projectId}/contracts/${contractId}/checks`)
  return null
}
