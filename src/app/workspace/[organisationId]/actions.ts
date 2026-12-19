// SPDX-License-Identifier: AGPL-3.0-only
"use server"

import { revalidatePath } from "next/cache"
import { redirect } from "next/navigation"
import { getTranslations } from "next-intl/server"
import { writableOrganisationIdentity } from "@/app/_identity"
import { isUkCompanyCountry, readCompanyProfileForm } from "@/lib/company-profile"
import { saveCompanyProfile } from "@/server/company-profile"
import { copyClientName, type ClientNameCopy } from "@/server/client-name-copies"
import { changeOrganisationIsolation } from "@/server/organisation-isolation"
import { createOrganisationClient, linkProjectClient, renameOrganisationClient, unlinkProjectClient } from "@/server/clients"
import { organisationName, organisationNameLimit, validUuid } from "@/server/organisations"
import { createProject, projectName, projectNameLimit } from "@/server/projects"
import { markWorkspaceNotificationsRead, setWorkspaceNotificationRead, validWorkspaceNotificationPriority, validWorkspaceNotificationType,
  type WorkspaceNotificationKey, type WorkspaceNotificationPriority, type WorkspaceNotificationType } from "@/server/workspace-notifications"



export async function saveNotification(organisationId: string, key: WorkspaceNotificationKey, read: boolean, observedRevision: number | undefined, _previous: string | null) {
  const t = await getTranslations("notificationInbox")
  if (!validUuid(organisationId)) return t("organisationUnavailable")
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity) return t("unverifiedRequest")
  const saved = await setWorkspaceNotificationRead(identity.runtime.applicationPool, {
    organisationId, actorId: identity.actor.id,
  }, key, read, observedRevision).catch(() => undefined)
  if (saved === false) return t("notificationUnavailable")
  if (!saved) return t("changeFailed")
  revalidatePath(`/workspace/${organisationId}/notifications`)
  return null
}

export async function markAllNotificationsRead(organisationId: string, projectId: string | undefined,
  type: WorkspaceNotificationType | undefined, priority: WorkspaceNotificationPriority | undefined, _previous: string | null) {
  const t = await getTranslations("notificationInbox")
  if (!validUuid(organisationId) || (projectId !== undefined && !validUuid(projectId)) ||
    (type !== undefined && !validWorkspaceNotificationType(type)) ||
    (priority !== undefined && !validWorkspaceNotificationPriority(priority))) return t("scopeUnavailable")
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity) return t("unverifiedRequest")
  const changed = await markWorkspaceNotificationsRead(identity.runtime.applicationPool, {
    organisationId, actorId: identity.actor.id,
  }, projectId, type, priority).catch(() => undefined)
  if (changed === undefined) return t("batchFailed")
  revalidatePath(`/workspace/${organisationId}/notifications`)
  return null
}

export async function saveOrganisationProfile(organisationId: string, base: number, requestId: string,
  _previous: string | null, form: FormData) {
  if (![organisationId, requestId].every(validUuid)) return "This organisation is unavailable."
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity) return "Could not verify this request."
  const details = readCompanyProfileForm(form)
  if (!details) return "Enter at least one detail and check the field lengths."
  const saved = await saveCompanyProfile(identity.runtime.applicationPool, {
    organisationId, actorId: identity.actor.id,
  }, { base, requestId, details }).catch(() => undefined)
  if (saved === "conflict") return "A newer profile was saved. Reload the company profile before saving your changes."
  if (saved === "unavailable") return "This profile is only available to organisation owners."
  if (saved === "invalidVat") {
    const t = await getTranslations("companyVat")
    return t(isUkCompanyCountry(details.registrationCountry) ? "invalidUk" : "invalid")
  }
  if (saved !== "saved") return "Could not save the company profile. Try again."
  revalidatePath(`/workspace/${organisationId}/profile`)
  return null
}

export async function saveOrganisationIsolation(organisationId: string, version: number, _previous: string | null, form: FormData) {
  const [t, language] = await Promise.all([getTranslations("organisation"), getTranslations("language")])
  if (!validUuid(organisationId)) return t("unavailable")
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity) return language("unverified")
  const setting = form.get("isolated")
  if (setting !== null && setting !== "on") return t("invalidIsolation")
  const saved = await changeOrganisationIsolation(identity.runtime.applicationPool, {
    organisationId, actorId: identity.actor.id,
  }, version, setting === "on").catch(() => undefined)
  if (saved === "unavailable") return t("ownerOnly")
  if (saved === "conflict") return t("isolationConflict")
  if (saved !== "saved") return t("isolationFailed")
  revalidatePath("/workspace")
  revalidatePath(`/workspace/${organisationId}`)
  revalidatePath(`/workspace/${organisationId}/security`)
  return null
}

export async function addProject(organisationId: string, requestId: string, _previous: string | null, form: FormData) {
  const [t, language] = await Promise.all([getTranslations("organisation"), getTranslations("language")])
  if (!validUuid(organisationId) || !validUuid(requestId)) return t("unavailable")
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity) return language("unverified")
  const title = projectName(form.get("name"))
  if (!title) return t("invalidProjectName", { count: projectNameLimit })

  const project = await createProject(identity.runtime.applicationPool, {
    organisationId, actorId: identity.actor.id,
  }, requestId, title).catch(() => undefined)
  if (project === undefined) return t("createFailed")
  if (!project) return t("projectUnavailable")
  redirect(`/workspace/${organisationId}/projects/${project.id}`)
}

export async function addOrganisationClient(organisationId: string, requestId: string, _previous: string | null, form: FormData) {
  if (![organisationId, requestId].every(validUuid)) return "This organisation is unavailable."
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity) return "Could not verify this request."
  const name = organisationName(form.get("name"))
  if (!name) return "Enter a client name of up to " + organisationNameLimit + " characters."

  const client = await createOrganisationClient(identity.runtime.applicationPool, {
    organisationId, actorId: identity.actor.id,
  }, requestId, name).catch(() => undefined)
  if (client === undefined) return "Could not create the client. Try again."
  if (!client) return "This client could not be created for this organisation."
  const directory = "/workspace/" + organisationId + "/clients"
  revalidatePath(directory)
  redirect(directory + "#client-" + client.id)
}

export async function saveOrganisationClientName(organisationId: string, clientId: string, base: number,
  requestId: string, _previous: string | null, form: FormData) {
  const [t, language] = await Promise.all([getTranslations("clientDirectory"), getTranslations("language")])
  if (![organisationId, clientId, requestId].every(validUuid)) return t("renameUnavailable")
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity) return language("unverified")
  const name = organisationName(form.get("name"))
  if (!name) return t("renameInvalid", { count: organisationNameLimit })
  const result = await renameOrganisationClient(identity.runtime.applicationPool, {
    organisationId, actorId: identity.actor.id,
  }, { clientId, requestId, base, name }).catch(() => undefined)
  if (result === "unavailable") return t("renameUnavailable")
  if (result === "conflict") return t("renameConflict")
  if (result !== "saved") return t("renameFailed")
  const directory = `/workspace/${organisationId}/clients`
  revalidatePath(directory)
  redirect(`${directory}#client-${clientId}`)
}

export async function confirmClientNameCopy(organisationId: string, input: ClientNameCopy, _previous: string | null) {
  const t = await getTranslations("clientDirectory.copy")
  if (!validUuid(organisationId)) return t("unavailable")
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity) return t("unavailable")
  const result = await copyClientName(identity.runtime.applicationPool, {
    organisationId, actorId: identity.actor.id,
  }, input, identity.factorConfirmed).catch(() => undefined)
  if (result === "unavailable") return t("unavailable")
  if (result === "stale") return t("stale")
  if (result !== "saved") return t("failed")
  const destination = `/workspace/${input.destinationId}/clients`
  revalidatePath(destination)
  redirect(`${destination}#client-${input.requestId}`)
}

export async function addClientLink(organisationId: string, projectId: string, requestId: string, _previous: string | null, form: FormData) {
  const clientId = form.get("client")
  if (typeof clientId !== "string" || ![organisationId, projectId, clientId, requestId].every(validUuid)) return "Choose a client."
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity) return "Could not verify this request."
  const saved = await linkProjectClient(identity.runtime.applicationPool, {
    organisationId, projectId, actorId: identity.actor.id,
  }, clientId, requestId).catch(() => undefined)
  if (saved === undefined) return "Could not link the client. Try again."
  if (!saved) return "This client or project is unavailable."
  const clients = "/workspace/" + organisationId + "/projects/" + projectId + "/clients"
  revalidatePath(clients)
  revalidatePath("/workspace/" + organisationId + "/clients")
  redirect(clients + "#client-" + clientId)
}

export async function removeClientLink(organisationId: string, projectId: string, clientId: string,
  requestId: string, associationId: string, _previous: string | null) {
  const t = await getTranslations("clientLinks")
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity || ![organisationId, projectId, clientId, requestId, associationId].every(validUuid)) return t("unavailable")
  const removed = await unlinkProjectClient(identity.runtime.applicationPool, {
    organisationId, projectId, actorId: identity.actor.id,
  }, clientId, requestId, associationId).catch(() => undefined)
  if (removed === undefined) return t("failed")
  if (!removed) return t("unavailable")

  const clients = "/workspace/" + organisationId + "/projects/" + projectId + "/clients"
  revalidatePath(clients)
  revalidatePath("/workspace/" + organisationId + "/clients")
  redirect(clients + "#project-clients-title")
}
