// SPDX-License-Identifier: AGPL-3.0-only
"use server"

import { refresh, revalidatePath } from "next/cache"
import { redirect } from "next/navigation"
import { getTranslations } from "next-intl/server"
import { writableOrganisationIdentity } from "@/app/_identity"
import { validUuid } from "@/server/organisations"
import { applyHistoricalUndo } from "@/server/historical-undo"
import { nameContractSnapshot, restoreContractSnapshot } from "@/server/contract-snapshots"
import { saveSnapshotDisplayLabel } from "@/server/snapshot-display-labels"
import { contractTitle, duplicateContractSnapshot, snapshotCopyId } from "@/server/contracts"
import { approveSnapshot, returnSnapshotForRevision, submitSnapshotForReview } from "@/server/snapshot-review-requests"
import { linkSnapshotSchedule, listCopyScheduleCandidates, scheduleTarget, unlinkSnapshotSchedule } from "@/server/snapshot-schedules"
import { recordSigningDeclaration, signingDate } from "@/server/snapshot-signing"
import { noteText } from "@/lib/clause-notes"
import { validSnapshotName } from "@/lib/snapshots"

async function writeScope(organisationId: string, projectId: string, contractId: string) {
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity ||
    ![organisationId, projectId, contractId].every(validUuid)) return null
  return {
    pool: identity.runtime.applicationPool,
    scope: { organisationId, projectId, contractId, actorId: identity.actor.id },
    href: `/workspace/${organisationId}/projects/${projectId}/contracts/${contractId}`,
  }
}

export async function nameSnapshot(organisationId: string, projectId: string, contractId: string,
  id: string, revision: number, showNamedFirst: boolean, _previous: string | null, form: FormData) {
  const identity = await writeScope(organisationId, projectId, contractId)
  const errors = await getTranslations("versionActions.errors")
  if (!identity) return errors("unverified")
  const value = form.get("name")
  const name = typeof value === "string" ? value.trim() : null
  if (!validSnapshotName(name)) return errors("snapshotName")
  const saved = await nameContractSnapshot(identity.pool, identity.scope, { id, revision, name }).catch(() => null)
  if (!saved) return errors("nameFailed")
  revalidatePath(identity.href + "/versions")
  redirect(`${identity.href}/versions?compare=${saved.revision}${showNamedFirst ? "&history=named" : ""}`)
}

export async function changeSnapshotLabel(organisationId: string, projectId: string, contractId: string,
  snapshotId: string, requestId: string, base: number, _previous: string | null, form: FormData) {
  const identity = await writeScope(organisationId, projectId, contractId)
  const t = await getTranslations("snapshotLabels")
  if (!identity || !validUuid(snapshotId)) return t("unavailable")
  const value = form.get("name")
  const label = typeof value === "string" ? value.trim() : ""
  const result = await saveSnapshotDisplayLabel(identity.pool, identity.scope, { base, snapshotId, requestId, label })
    .catch(() => undefined)
  if (result !== "saved") return t(result ?? "failed")
  const versions = identity.href + "/versions"
  revalidatePath(versions)
  redirect(versions + "#snapshot-" + snapshotId)
}

export async function restoreSnapshot(organisationId: string, projectId: string, contractId: string,
  id: string, requestId: string, base: number) {
  const identity = await writeScope(organisationId, projectId, contractId)
  const errors = await getTranslations("versionActions.errors")
  if (!identity) return errors("unverified")
  const restored = await restoreContractSnapshot(identity.pool, identity.scope, id, { requestId, base }).catch(() => null)
  if (restored?.status === "conflict") return errors("restoreConflict")
  if (restored?.status !== "saved") return errors("restoreFailed")
  redirect(identity.href)
}

export async function loadCopyScheduleCandidates(organisationId: string, projectId: string, contractId: string, snapshotId: string,
  destination: string) {
  const identity = await writeScope(organisationId, projectId, contractId)
  if (!identity || !validUuid(snapshotId) || !validUuid(destination)) return null
  return listCopyScheduleCandidates(identity.pool, { ...identity.scope, snapshotId }, destination).catch(() => null)
}

export async function duplicateSnapshot(organisationId: string, projectId: string, contractId: string,
  snapshotId: string, copyId: string, chooseDestination: boolean, _previous: string | null, form: FormData) {
  const identity = await writeScope(organisationId, projectId, contractId)
  const errors = await getTranslations("versionActions.errors")
  if (!identity) return errors("unverified")
  const title = contractTitle(form.get("name"))
  if (!title) return errors("draftTitle")
  const variables = new Map<string, string>()
  for (const [name, value] of form) {
    if (!name.startsWith("copy-variable-")) continue
    const id = name.slice("copy-variable-".length).toLowerCase()
    if (!validUuid(id) || typeof value !== "string" || variables.has(id)) return errors("variables")
    variables.set(id, value)
  }
  const destination = chooseDestination ? form.get("destination") : projectId
  const requestId = chooseDestination ? form.get("copyRequestId") : copyId
  const t = await getTranslations("snapshotCopy")
  if (typeof destination !== "string" || !validUuid(destination) || typeof requestId !== "string" || !validUuid(requestId)) {
    return t("failed")
  }
  const schedules = form.getAll("copy-schedule")
  if ((!chooseDestination && schedules.length) || !schedules.every((entry): entry is string => scheduleTarget(entry) !== null)) {
    return t("scheduleSelectionUnavailable")
  }
  const id = chooseDestination ? snapshotCopyId(requestId, destination) : requestId
  const copy = await duplicateContractSnapshot(identity.pool, identity.scope, {
    snapshotId, copyId: id, title, variables, destinationProjectId: destination, schedules,
  }).catch(() => null)
  if (!copy) {
    if (chooseDestination) refresh()
    return t(schedules.length ? "scheduleSelectionUnavailable" : "failed")
  }
  redirect(`/workspace/${organisationId}/projects/${destination}/contracts/${copy.id}`)
}

export async function declareSnapshotSigned(organisationId: string, projectId: string, contractId: string,
  snapshot: string, id: string, corrects: string | null, _previous: string | null, form: FormData) {
  const identity = await writeScope(organisationId, projectId, contractId)
  const errors = await getTranslations("versionActions.errors")
  if (!identity) return errors("unverified")
  const signedOn = signingDate(form.get("signedOn"))
  const explanation = noteText(form.get("explanation"))
  if (!signedOn || !explanation) return errors("signingDetails")
  const result = await recordSigningDeclaration(identity.pool, identity.scope, {
    snapshot, id, corrects, signedOn, explanation,
  }).catch(() => undefined)
  if (result === "conflict") return errors("signingConflict")
  if (result === "unavailable") return errors("snapshotUnavailable")
  if (result !== "saved") return errors("signingFailed")
  redirect(`${identity.href}/versions#snapshot-${snapshot}`)
}

export async function undoRevision(organisationId: string, projectId: string, contractId: string,
  requestId: string, base: number, revision: number, _previous: string | null, _form: FormData) {
  const identity = await writeScope(organisationId, projectId, contractId)
  const errors = await getTranslations("versionActions.errors")
  if (!identity) return errors("unverified")
  const result = await applyHistoricalUndo(identity.pool, identity.scope, { requestId, base, revision }).catch(() => undefined)
  if (result?.status === "conflict") return errors("undoConflict")
  if (result?.status === "blocked") return errors("undoBlocked")
  if (result?.status !== "saved") return errors("undoFailed")
  redirect(identity.href + "/versions#revision-" + result.revision)
}

export async function requestSnapshotReview(organisationId: string, projectId: string, contractId: string,
  snapshotId: string, _previous: string | null) {
  const identity = await writeScope(organisationId, projectId, contractId)
  const errors = await getTranslations("versionActions.errors")
  if (!identity) return errors("unverified")
  const request = await submitSnapshotForReview(identity.pool, identity.scope, snapshotId).catch(() => undefined)
  if (request === null) return errors("reviewUnavailable")
  if (!request) return errors("reviewFailed")
  revalidatePath("/workspace")
  revalidatePath(`/workspace/${organisationId}/reviews`)
  revalidatePath(`${identity.href}/versions`)
  redirect(`${identity.href}/versions#snapshot-${request.snapshotId}`)
}

export async function returnSnapshotReview(organisationId: string, projectId: string, contractId: string,
  snapshotId: string, _previous: string | null, form: FormData) {
  return saveSnapshotDecision(organisationId, projectId, contractId, snapshotId, "return", form)
}

export async function approveSnapshotReview(organisationId: string, projectId: string, contractId: string,
  snapshotId: string, _previous: string | null, form: FormData) {
  return saveSnapshotDecision(organisationId, projectId, contractId, snapshotId, "approve", form)
}

async function saveSnapshotDecision(organisationId: string, projectId: string, contractId: string,
  snapshotId: string, mode: "approve" | "return", form: FormData) {
  const identity = await writeScope(organisationId, projectId, contractId)
  const errors = await getTranslations("versionActions.errors")
  if (!identity) return errors("unverified")
  const reason = noteText(form.get("reason"))
  if (!reason) return errors("decisionReason")
  const decide = mode === "approve" ? approveSnapshot : returnSnapshotForRevision
  const result = await decide(identity.pool, identity.scope, snapshotId, reason).catch(() => undefined)
  if (result === "conflict") return errors("decisionConflict")
  if (result === "findings") return errors("decisionFindings")
  if (result === "unavailable") return errors("decisionUnavailable")
  if (result !== "saved") return errors("decisionFailed")
  revalidatePath("/workspace")
  revalidatePath(`/workspace/${organisationId}/reviews`)
  revalidatePath(`${identity.href}/versions`)
  redirect(`${identity.href}/versions#snapshot-${snapshotId}`)
}

export async function changeSnapshotSchedule(organisationId: string, projectId: string, contractId: string,
  snapshotId: string, operation: "link" | "unlink", id: string, _previous: string | null, form: FormData) {
  const identity = await writeScope(organisationId, projectId, contractId)
  const errors = await getTranslations("versionActions.errors")
  if (!identity || !validUuid(snapshotId)) return errors("unverified")
  const scope = { ...identity.scope, snapshotId }
  const target = form.get("schedule")
  const operationResult = operation === "unlink" ? unlinkSnapshotSchedule(identity.pool, scope, id)
    : operation === "link" && typeof target === "string" && target
      ? linkSnapshotSchedule(identity.pool, scope, id, target) : null
  if (!operationResult) return errors("schedule")
  const saved = await operationResult.catch(() => false)
  if (!saved) return errors("scheduleFailed")
  const href = `${identity.href}/versions/${snapshotId}/schedules`
  revalidatePath(href)
  redirect(href)
}
