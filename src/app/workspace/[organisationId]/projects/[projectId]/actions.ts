// SPDX-License-Identifier: AGPL-3.0-only
"use server"

import { revalidatePath } from "next/cache"
import { getTranslations } from "next-intl/server"
import { redirect } from "next/navigation"
import { draftWriteIdentity, writableOrganisationIdentity } from "@/app/_identity"
import { setContractPin } from "@/server/contract-pins"
import { setContractFavourite } from "@/server/contract-favourites"
import { setContractTag } from "@/server/contract-tags"
import { setClauseReaction } from "@/server/clause-reactions"
import { createClauseNote, recordClauseActivity, type ClauseActivityInput } from "@/server/contract-notes"
import { changeContractCompanyProfile, changeContractDraftingBrief, changeContractGoverningLaw, changeContractLetterhead, changeContractReviewDates, contractTitle, contractTitleLimit, createContract, createContractFromProjectTemplate, saveContract } from "@/server/contracts"
import { recordDraftingDecision } from "@/server/drafting-decisions"
import { validUuid } from "@/server/organisations"
import { holdReasonLimit, saveProjectHold } from "@/server/project-holds"
import { projectName, projectNameLimit, renameProject, setProjectArchived } from "@/server/projects"
import type { DraftSave } from "@/lib/draft-save"
import { draftingBriefFields, parseDraftingBrief } from "@/lib/drafting-brief"
import { parseReviewDates } from "@/lib/review-dates"
import { isClauseId, type ClauseId } from "@/lib/contract"
import { contractTagLabel, contractTagLimit } from "@/lib/contract-tags"
import { noteText, validNoteReaction, validNoteReason, type ClauseNoteRange } from "@/lib/clause-notes"
import { contractRevisionNumber } from "@/lib/contract-links"
import { isDraftingDecisionState } from "@/lib/drafting-questions"
import { findStarterTemplate } from "@/lib/starter-templates"
import { parseProjectTemplateOutlineForm } from "@/lib/project-template-outlines"
import { createProjectTemplate, setProjectTemplateAvailability } from "@/server/project-templates"
import { parseGoverningLaw } from "@/lib/governing-law"
import { projectFoldersHref } from "@/lib/project-folders"
import { createProjectFolder, moveContractToFolder, renameProjectFolder } from "@/server/project-folders"
import { reportFailure } from "@/server/diagnostics"



export async function saveProjectName(organisationId: string, projectId: string, version: number,
  _previous: string | null, form: FormData) {
  const t = await getTranslations("projectActions")
  if (![organisationId, projectId].every(validUuid)) return t("projectUnavailable")
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity) return t("unverified")
  const name = projectName(form.get("name"))
  if (!name) return t("invalidProjectName", { count: projectNameLimit })

  const renamed = await renameProject(identity.runtime.applicationPool, {
    organisationId, projectId, actorId: identity.actor.id,
  }, version, name).catch(() => undefined)
  if (renamed === "conflict") return t("projectConflict")
  if (renamed === "unavailable") return t("projectUnavailable")
  if (!renamed) return t("projectRenameFailed")
  redirect(`/workspace/${organisationId}/projects/${projectId}`)
}

export async function saveProjectArchive(organisationId: string, projectId: string, version: number,
  archived: boolean, _previous: string | null) {
  const t = await getTranslations("projectActions")
  if (![organisationId, projectId].every(validUuid)) return t("projectUnavailable")
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity) return t("unverified")
  const result = await setProjectArchived(identity.runtime.applicationPool, {
    organisationId, projectId, actorId: identity.actor.id,
  }, version, archived).catch(() => undefined)
  if (result === "conflict") return t("archiveConflict")
  if (result === "unavailable") return t("projectUnavailable")
  if (result !== "saved") return t("archiveFailed")
  const workspace = `/workspace/${organisationId}`
  revalidatePath("/workspace")
  revalidatePath(workspace)
  revalidatePath(workspace + "/questions")
  revalidatePath(workspace + "/reviews")
  redirect(workspace + "/projects/" + projectId + "/settings")
}

export async function savePreservationHold(organisationId: string, projectId: string, base: number,
  requestId: string, active: boolean, _previous: string | null, form: FormData) {
  const t = await getTranslations("projectActions")
  if (![organisationId, projectId].every(validUuid)) return t("projectUnavailable")
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity) return t("unverified")
  const result = await saveProjectHold(identity.runtime.applicationPool, {
    organisationId, projectId, actorId: identity.actor.id,
  }, { base, requestId, active, reason: form.get("reason") }).catch(() => undefined)
  if (result === "invalid") return t("invalidHoldReason", { count: holdReasonLimit })
  if (result === "conflict") return t("holdConflict")
  if (result === "unavailable") return t("projectUnavailable")
  if (result !== "saved") return t("holdFailed")
  const path = `/workspace/${organisationId}/projects/${projectId}/settings`
  revalidatePath(path)
  redirect(path)
}

async function createProjectDraft(organisationId: string, projectId: string, requestId: string, form: FormData,
  template?: { kind: "starter" | "project"; id: string; version: number }) {
  const [t, preference] = await Promise.all([getTranslations("project"), getTranslations("language")])
  if (![organisationId, projectId, requestId].every(validUuid)) return t("unavailable")
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity) return preference("unverified")
  const title = contractTitle(form.get("name"))
  if (!title) return t("invalidTitle", { count: contractTitleLimit })
  const law = parseGoverningLaw(form.get("governingLaw"), form.get("customLaw"))
  if (law === undefined) return t("invalidLaw")
  if (template?.kind === "starter" && findStarterTemplate(template.id)?.version !== template.version) {
    return t("starterUnavailable")
  }

  const pool = identity.runtime.applicationPool
  const scope = { organisationId, projectId, contractId: requestId, actorId: identity.actor.id }
  const contract = await (template?.kind === "project"
    ? createContractFromProjectTemplate(pool, scope, title, template, law)
    : createContract(pool, scope, title, template, law)).catch(() => undefined)
  if (contract === undefined) return t("draftCreateFailed")
  if (!contract) return t(template?.kind === "project" ? "projectTemplateUnavailable" : "draftDenied")
  redirect(`/workspace/${organisationId}/projects/${projectId}/contracts/${contract.id}`)
}

export async function updateContractFavourite(organisationId: string, projectId: string, contractId: string,
  favourite: boolean, _previous: string | null) {
  const [t, preference] = await Promise.all([getTranslations("project"), getTranslations("language")])
  if (![organisationId, projectId, contractId].every(validUuid) || typeof favourite !== "boolean") return t("draftUnavailable")
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity) return preference("unverified")
  const result = await setContractFavourite(identity.runtime.applicationPool, {
    organisationId, projectId, contractId, actorId: identity.actor.id,
  }, favourite).catch(() => undefined)
  if (result === "unavailable") return t("draftUnavailable")
  if (result !== "saved") return t("favouriteFailed")
  revalidatePath(`/workspace/${organisationId}/projects/${projectId}`)
  return null
}

export async function updateContractPin(organisationId: string, projectId: string, contractId: string,
  pinned: boolean, _previous: string | null) {
  const [t, preference] = await Promise.all([getTranslations("project"), getTranslations("language")])
  if (![organisationId, projectId, contractId].every(validUuid) || typeof pinned !== "boolean") return t("draftUnavailable")
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity) return preference("unverified")
  const result = await setContractPin(identity.runtime.applicationPool, {
    organisationId, projectId, contractId, actorId: identity.actor.id,
  }, pinned).catch(() => undefined)
  if (result === "unavailable") return t("pinDenied")
  if (result !== "saved") return t("pinFailed")
  revalidatePath(`/workspace/${organisationId}/projects/${projectId}`)
  return null
}

export async function updateContractTag(organisationId: string, projectId: string, contractId: string,
  removeLabel: string | null, _previous: string | null, form: FormData) {
  const t = await getTranslations("projectActions")
  if (![organisationId, projectId, contractId].every(validUuid)) return t("draftUnavailable")
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity) return t("unverified")
  const label = contractTagLabel(removeLabel ?? form.get("name"))
  if (!label) return t("invalidTag", { count: contractTagLimit })
  const result = await setContractTag(identity.runtime.applicationPool, {
    organisationId, projectId, contractId, actorId: identity.actor.id,
  }, label, removeLabel === null).catch(() => undefined)
  if (result === false) return t("tagDenied")
  if (!result) return t("tagFailed")
  const project = `/workspace/${organisationId}/projects/${projectId}`
  revalidatePath(project)
  revalidatePath(project + "/folders")
  revalidatePath(project + "/contracts/" + contractId + "/tags")
  return null
}

export async function addContract(organisationId: string, projectId: string, requestId: string, _previous: string | null, form: FormData) {
  return createProjectDraft(organisationId, projectId, requestId, form)
}

export async function addStarterContract(organisationId: string, projectId: string, requestId: string,
  starterId: string, starterVersion: number, _previous: string | null, form: FormData) {
  return createProjectDraft(organisationId, projectId, requestId, form, { kind: "starter", id: starterId, version: starterVersion })
}

export async function addProjectTemplateContract(organisationId: string, projectId: string, requestId: string,
  templateId: string, version: number, _previous: string | null, form: FormData) {
  return createProjectDraft(organisationId, projectId, requestId, form, { kind: "project", id: templateId, version })
}

export async function saveProjectTemplate(organisationId: string, projectId: string, templateId: string,
  _previous: string | null, form: FormData) {
  const t = await getTranslations("projectActions")
  if (![organisationId, projectId, templateId].every(validUuid)) return t("projectUnavailable")
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity) return t("unverified")
  const template = parseProjectTemplateOutlineForm(form)
  if (!template) return (await getTranslations("projectTemplateVersion"))("invalidOutline")
  const saved = await createProjectTemplate(identity.runtime.applicationPool, {
    organisationId, projectId, actorId: identity.actor.id,
  }, templateId, template).catch(() => undefined)
  if (!saved) return t("templateFailed")
  const library = `/workspace/${organisationId}/projects/${projectId}/templates/project`
  revalidatePath(library)
  redirect(library + "?template=" + saved.id)
}

export async function changeProjectTemplateAvailability(organisationId: string, projectId: string, templateId: string,
  version: number, base: number, requestId: string, withdrawn: boolean, _previous: string | null) {
  const t = await getTranslations("projectActions")
  if (![organisationId, projectId, templateId, requestId].every(validUuid)) return t("templateUnavailable")
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity) return t("unverified")
  const result = await setProjectTemplateAvailability(identity.runtime.applicationPool, {
    organisationId, projectId, actorId: identity.actor.id,
  }, { id: templateId, version }, { base, requestId, withdrawn }).catch(() => undefined)
  if (result === "conflict") return t("availabilityConflict")
  if (result !== "saved") return t("availabilityFailed")
  const project = `/workspace/${organisationId}/projects/${projectId}`
  const library = project + "/templates/project"
  revalidatePath(library)
  revalidatePath(project + "/contracts/new")
  const query = new URLSearchParams({ template: templateId, version: String(version) })
  if (withdrawn) query.set("manage", "withdrawn")
  redirect(library + "?" + query)
}

export async function saveDraftingDecision(organisationId: string, projectId: string, contractId: string,
  question: string, id: string, _previous: string | null, form: FormData) {
  const t = await getTranslations("projectActions")
  if (![organisationId, projectId, contractId, id].every(validUuid)) return t("draftUnavailable")
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity) return t("unverified")
  const revision = contractRevisionNumber(form.get("revision"))
  const replaces = form.get("replaces") || null
  const state = form.get("state")
  const body = form.get("body")
  if (revision === null || (replaces !== null && typeof replaces !== "string") || !isDraftingDecisionState(state) ||
    (body !== null && typeof body !== "string")) return t("invalidDecision")

  const result = await recordDraftingDecision(identity.runtime.applicationPool, {
    organisationId, projectId, contractId, actorId: identity.actor.id,
  }, { question, id, replaces, revision, state, body }).catch(() => undefined)
  if (result === "invalid") return t("missingDecision")
  if (result === "conflict") return t("decisionConflict")
  if (result === "unavailable") return t("questionUnavailable")
  if (result !== "saved") return t("decisionFailed")
  revalidatePath("/workspace")
  revalidatePath(`/workspace/${organisationId}/questions`)
  revalidatePath(`/workspace/${organisationId}/projects/${projectId}/contracts/${contractId}`)
  return null
}

export async function saveContractGoverningLaw(organisationId: string, projectId: string, contractId: string,
  requestId: string, base: number, _previous: string | null, form: FormData) {
  const t = await getTranslations("projectActions")
  if (![organisationId, projectId, contractId, requestId].every(validUuid)) return t("draftUnavailable")
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity) return t("unverified")
  const law = parseGoverningLaw(form.get("governingLaw"), form.get("customLaw"))
  if (law === undefined) return t("invalidLaw")
  const scope = { organisationId, projectId, contractId, actorId: identity.actor.id }
  const result = await changeContractGoverningLaw(identity.runtime.applicationPool, scope, { requestId, base, law })
    .catch(() => undefined)
  if (result?.status === "conflict") return t("settingsConflict")
  if (result?.status === "unavailable") return t("lawDenied")
  if (result?.status !== "saved") return t("lawFailed")
  const href = `/workspace/${organisationId}/projects/${projectId}/contracts/${contractId}`
  revalidatePath(href)
  redirect(href)
}

export async function saveContractReviewDates(organisationId: string, projectId: string, contractId: string,
  requestId: string, base: number, _previous: string | null, form: FormData) {
  const t = await getTranslations("projectActions")
  if (![organisationId, projectId, contractId, requestId].every(validUuid)) return t("draftUnavailable")
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity) return t("unverified")
  const dates = parseReviewDates(form.get("execution"), form.get("assessment"))
  if (!dates) return t("invalidDates")
  const scope = { organisationId, projectId, contractId, actorId: identity.actor.id }
  const result = await changeContractReviewDates(identity.runtime.applicationPool, scope, { requestId, base, dates })
    .catch(() => undefined)
  if (result?.status === "conflict") return t("settingsConflict")
  if (result?.status === "unavailable") return t("datesDenied")
  if (result?.status !== "saved") return t("datesFailed")
  const href = `/workspace/${organisationId}/projects/${projectId}/contracts/${contractId}`
  revalidatePath(href)
  redirect(href)
}

export async function saveContractDraftingBrief(organisationId: string, projectId: string, contractId: string,
  requestId: string, base: number, _previous: string | null, form: FormData) {
  const t = await getTranslations("projectActions")
  if (![organisationId, projectId, contractId, requestId].every(validUuid)) return t("draftUnavailable")
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity) return t("unverified")
  const fields = Object.fromEntries(draftingBriefFields.map(({ name }) => [name, form.get(name) ?? ""]))
  const brief = parseDraftingBrief({ ...fields, notApplicable: form.getAll("notApplicable") })
  if (!brief) return t("invalidBrief")
  const scope = { organisationId, projectId, contractId, actorId: identity.actor.id }
  const result = await changeContractDraftingBrief(identity.runtime.applicationPool, scope, { requestId, base, brief })
    .catch(() => undefined)
  if (result?.status === "conflict") return t("settingsConflict")
  if (result?.status === "unavailable") return t("briefDenied")
  if (result?.status !== "saved") return t("briefFailed")
  const href = `/workspace/${organisationId}/projects/${projectId}/contracts/${contractId}`
  revalidatePath(href)
  redirect(href)
}

export async function saveCompanyProfileSelection(organisationId: string, projectId: string, contractId: string,
  requestId: string, base: number, _previous: string | null, form: FormData) {
  const t = await getTranslations("contractCompanyProfile")
  if (![organisationId, projectId, contractId, requestId].every(validUuid)) return t("unavailable")
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity) return t("unavailable")
  const input = form.get("profileVersion")
  const version = contractRevisionNumber(input)
  if (input !== "" && version === null) return t("invalid")
  const scope = { organisationId, projectId, contractId, actorId: identity.actor.id }
  const result = await changeContractCompanyProfile(identity.runtime.applicationPool, scope, { requestId, base, version })
    .catch(() => undefined)
  if (result?.status === "conflict") return t("conflict")
  if (result?.status === "unavailable") return t("unavailable")
  if (result?.status !== "saved") return t("failed")

  const href = `/workspace/${organisationId}/projects/${projectId}/contracts/${contractId}`
  revalidatePath(href)
  revalidatePath(href + "/settings")
  redirect(href + "/settings")
}

export async function saveContractPresentation(organisationId: string, projectId: string, contractId: string,
  requestId: string, base: number, _previous: string | null, form: FormData) {
  const t = await getTranslations("projectActions")
  if (![organisationId, projectId, contractId, requestId].every(validUuid)) return t("draftUnavailable")
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity) return t("unverified")
  const value = form.get("letterhead")
  const [id, version, ...extra] = typeof value === "string" ? value.split(":") : []
  if (value !== "plain" && (!id || !validUuid(id) || !/^[1-9]\d{0,9}$/.test(version ?? "") ||
    Number(version) > 2_147_483_647 || extra.length)) return t("invalidLetterhead")
  const scope = { organisationId, projectId, contractId, actorId: identity.actor.id }
  const selection = value === "plain" ? null : { id, version: Number(version) }
  const result = await changeContractLetterhead(identity.runtime.applicationPool, scope, { requestId, base, selection })
    .catch(() => undefined)
  if (result?.status === "conflict") return t("settingsConflict")
  if (result?.status === "unavailable") return t("letterheadUnavailable")
  if (result?.status !== "saved") return t("layoutFailed")
  const href = `/workspace/${organisationId}/projects/${projectId}/contracts/${contractId}`
  revalidatePath(href)
  redirect(href)
}

export async function writeContract(organisationId: string, projectId: string, contractId: string, actorId: string, input: DraftSave) {
  if (![organisationId, projectId, contractId].every(validUuid)) return { status: "unavailable" } as const
  const identity = await draftWriteIdentity(organisationId, actorId)
  if (identity.status !== "allowed") return { status: identity.status }
  try {
    const result = await saveContract(identity.runtime.applicationPool, {
      organisationId, projectId, contractId, actorId,
    }, input)
    if (result.status === "saved") return { ...result, savedAt: result.savedAt.toISOString() }
    if (result.status === "conflict") return {
      ...result,
      current: result.current && { ...result.current, savedAt: result.current.savedAt.toISOString() },
    }
    return result
  } catch (error) {
    reportFailure("request", error)
    return { status: "retry" } as const
  }
}

export async function addClauseNote(organisationId: string, projectId: string, contractId: string, id: string, revision: number,
  anchor: { clause: ClauseId; range: ClauseNoteRange } | null, _previous: string | null, form: FormData) {
  const t = await getTranslations("projectActions")
  if (![organisationId, projectId, contractId, id].every(validUuid)) return t("draftUnavailable")
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity) return t("unverified")
  const clause = form.get("clause")
  const reason = form.get("reason")
  const body = noteText(form.get("body"))
  if (!isClauseId(clause) || !validNoteReason(reason) || !body) return t("invalidNote")
  if (anchor && anchor.clause !== clause) return t("selectionRequired")

  const note = await createClauseNote(identity.runtime.applicationPool, {
    organisationId, projectId, contractId, actorId: identity.actor.id,
  }, { id, revision, clause, reason, body, range: anchor?.range }).catch(() => undefined)
  if (note === undefined) return t("noteFailed")
  if (!note) return t("noteDenied")
  const href = `/workspace/${organisationId}/projects/${projectId}/contracts/${contractId}/notes`
  revalidatePath(href)
  redirect(`${href}?clause=${note.clause}#note-${note.id}`)
}

export async function writeClauseDiscussion(organisationId: string, projectId: string, contractId: string,
  noteId: string, id: string, kind: ClauseActivityInput["kind"], _previous: string | null, form: FormData) {
  const t = await getTranslations("projectActions")
  if (![organisationId, projectId, contractId, noteId, id].every(validUuid)) return t("discussionUnavailable")
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity) return t("unverified")
  let input: ClauseActivityInput
  if (kind === "reply") {
    const body = noteText(form.get("body"))
    if (!body) return t("missingReply")
    const mention = form.get("mention")
    if (mention !== null && mention !== "" && (typeof mention !== "string" || !validUuid(mention))) return t("invalidMention")
    input = { noteId, id, kind, body, mentionId: typeof mention === "string" && mention ? mention : undefined }
  } else if (kind === "assign") {
    const recipient = form.get("assignee")
    if (typeof recipient !== "string" || (recipient && !validUuid(recipient))) return t("invalidAssignee")
    input = recipient ? { noteId, id, kind, assigneeId: recipient } : { noteId, id, kind: "unassign" }
  } else {
    if (kind !== "resolve" && kind !== "reopen") return t("discussionActionUnavailable")
    input = { noteId, id, kind }
  }
  const result = await recordClauseActivity(identity.runtime.applicationPool, {
    organisationId, projectId, contractId, actorId: identity.actor.id,
  }, input).catch(() => undefined)
  if (result === undefined) return t("discussionFailed")
  if (!result) return t("discussionUnavailable")
  const href = `/workspace/${organisationId}/projects/${projectId}/contracts/${contractId}/notes`
  revalidatePath(href)
  redirect(`${href}#note-${noteId}`)
}

export async function addProjectFolder(organisationId: string, projectId: string, parentId: string | null, requestId: string,
  _previous: string | null, form: FormData) {
  const t = await getTranslations("projectActions")
  if (![organisationId, projectId, requestId].every(validUuid) || (parentId !== null && !validUuid(parentId))) {
    return t("parentFolderUnavailable")
  }
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity) return t("unverified")
  const title = projectName(form.get("name"))
  if (!title) return t("invalidFolderName", { count: projectNameLimit })

  const folder = await createProjectFolder(identity.runtime.applicationPool, {
    organisationId, projectId, actorId: identity.actor.id,
  }, requestId, parentId, title).catch(() => undefined)
  if (folder === undefined) return t("folderFailed")
  if (!folder) return t("folderDenied")
  const project = "/workspace/" + organisationId + "/projects/" + projectId
  revalidatePath(projectFoldersHref(project))
  redirect(projectFoldersHref(project, folder.id))
}

export async function updateProjectFolderName(organisationId: string, projectId: string, folderId: string, version: number,
  _previous: string | null, form: FormData) {
  const t = await getTranslations("projectActions")
  if (![organisationId, projectId, folderId].every(validUuid)) return t("folderUnavailable")
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity) return t("unverified")
  const name = projectName(form.get("name"))
  if (!name) return t("invalidFolderName", { count: projectNameLimit })

  const result = await renameProjectFolder(identity.runtime.applicationPool, {
    organisationId, projectId, actorId: identity.actor.id,
  }, folderId, version, name).catch(() => undefined)
  if (result === "conflict") return t("folderConflict")
  if (result === "unavailable") return t("folderUnavailable")
  if (result !== "saved") return t("folderRenameFailed")
  const project = "/workspace/" + organisationId + "/projects/" + projectId
  revalidatePath(projectFoldersHref(project))
  redirect(projectFoldersHref(project, folderId))
}

export async function moveProjectContract(organisationId: string, projectId: string, contractId: string, version: number,
  _previous: string | null, form: FormData) {
  const t = await getTranslations("projectActions")
  const selected = form.get("folder")
  const folderId = selected === "root" ? null : selected
  if (![organisationId, projectId, contractId].every(validUuid) ||
    (folderId !== null && (typeof folderId !== "string" || !validUuid(folderId))) || selected === null) {
    return t("invalidDestination")
  }
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity) return t("unverified")
  const moved = await moveContractToFolder(identity.runtime.applicationPool, {
    organisationId, projectId, actorId: identity.actor.id,
  }, { contractId, folderId, version }).catch(() => undefined)
  if (moved === "conflict") return t("moveConflict")
  if (moved === "unavailable") return t("moveUnavailable")
  if (moved !== "saved") return t("moveFailed")
  const projectHref = "/workspace/" + organisationId + "/projects/" + projectId
  revalidatePath(projectFoldersHref(projectHref))
  redirect(projectFoldersHref(projectHref, folderId ?? undefined))
}

export async function writeNoteReaction(organisationId: string, projectId: string, contractId: string,
  noteId: string, _previous: string | null, form: FormData) {
  const t = await getTranslations("projectActions")
  if (![organisationId, projectId, contractId, noteId].every(validUuid)) return t("discussionUnavailable")
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity) return t("unverified")
  const value = form.get("reaction")
  const [kind, state, ...extra] = typeof value === "string" ? value.split(":") : []
  if (!validNoteReaction(kind) || (state !== "true" && state !== "false") || extra.length) return t("invalidReaction")
  const result = await setClauseReaction(identity.runtime.applicationPool, {
    organisationId, projectId, contractId, actorId: identity.actor.id,
  }, { noteId, kind, active: state === "true" }).catch(() => undefined)
  if (result !== "saved") return t("reactionFailed")
  revalidatePath(`/workspace/${organisationId}/projects/${projectId}/contracts/${contractId}/notes`)
  return null
}
