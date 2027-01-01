// SPDX-License-Identifier: AGPL-3.0-only
import { randomUUID } from "node:crypto"
import { cookies } from "next/headers"
import { notFound } from "next/navigation"
import Link from "next/link"
import { getTranslations } from "next-intl/server"
import { workspaceIdentity } from "@/app/_identity"
import { workspaceMenu } from "@/app/workspace/_menu"
import { manageCompanyExperience } from "@/server/company-experience"
import { confirmScenarioDecision, reviewScenario } from "@/app/workspace/review-scenario"
import { contractTest } from "@/app/workspace/contract-test"
import { generateScenario } from "@/app/workspace/generate-scenario"
import { companyExperience } from "@/app/workspace/company-experience"
import { scenarioBasis } from "@/app/workspace/scenario-basis"
import { ContractWorkspace } from "@/components/contract-workspace"
import { governingLawName } from "@/lib/governing-law"
import { unfilledMarkerEvidence } from "@/lib/draft-integrity"
import { references, targetClause } from "@/lib/contract"
import { savedQuote } from "@/lib/chat-quotes"
import { IdentityShell, IdentityUnavailable } from "@/components/identity-shell"
import { contractLink, parseContractLink, type ContractLinkQuery } from "@/lib/contract-links"
import { contractTabStorageKey, readContractTab } from "@/lib/contract-tabs"
import { findStarterVersion } from "@/lib/starter-templates"
import { editorMenuCookie } from "@/lib/workspace-menu"
import { readClauseNote } from "@/server/contract-notes"
import { readContract } from "@/server/contracts"
import { readCopySubstitutions } from "@/server/copy-substitutions"
import { pdfRendererSocket } from "@/server/client-pdf"
import { documentConversationsEnabled } from "@/server/document-conversations"
import { savedDraftingQuestions, inspectionPeriodQuestion } from "@/lib/drafting-questions"
import { listDraftingDecisions, listUnsettledAnswers } from "@/server/drafting-decisions"
import { listDraftingScheduleEvidence } from "@/server/drafting-schedule-sources"
import { readOrganisation, validUuid } from "@/server/organisations"
import { readProject } from "@/server/projects"
import { modelChatOptions } from "@/server/model-chat"
import { reviewMemory } from "@/app/workspace/extract-memory"
import { saveDraftingDecision, writeContract } from "../../actions"

export default async function ContractPage({ params, searchParams }: {
  params: Promise<{ organisationId: string; projectId: string; contractId: string }>
  searchParams: Promise<ContractLinkQuery>
}) {
  const { organisationId, projectId, contractId } = await params
  if (![organisationId, projectId, contractId].every(validUuid)) notFound()
  const target = parseContractLink(await searchParams)
  if (!target) notFound()
  const projectHref = `/workspace/${organisationId}/projects/${projectId}`
  const contractHref = `${projectHref}/contracts/${contractId}`
  const identity = await workspaceIdentity(organisationId, contractLink(contractHref, target))
  if (!identity) return <IdentityUnavailable />

  const pool = identity.runtime.applicationPool
  const scope = { organisationId, projectId, contractId, actorId: identity.actor.id }
  const context = await Promise.all([
    readContract(pool, scope, target.revision),
    readProject(pool, scope, projectId),
    readOrganisation(pool, scope),
    readCopySubstitutions(pool, scope),
  ]).catch(() => null)
  if (!context) return <IdentityUnavailable />
  const [contract, project, organisation, copySubstitutions] = context
  if (!contract || !project || !organisation) notFound()
  const fixed = target.revision !== undefined
  if (target.clause && !contract.draft.order.includes(target.clause)) {
    const t = await getTranslations("versionHistory.clauseUnavailable")
    return <IdentityShell>
      <section className="identity-card">
        <h1>{t("title")}</h1>
        <p>{t(fixed ? "revision" : "draft")}</p>
        <p><Link className="stored-project-link" href={contractLink(contractHref, { revision: target.revision })}>
          {t(fixed ? "openRevision" : "openDraft")}
        </Link></p>
      </section>
    </IdentityShell>
  }
  if (target.range && (!target.clause || !savedQuote(contract.draft, { clause: target.clause, ...target.range }))) notFound()
  const note = target.note ? await readClauseNote(pool, scope, target.note).catch(() => undefined) : null
  if (note === undefined) return <IdentityUnavailable />
  const annotation = note?.selection && note.revision === target.revision && note.clause === target.clause ? {
    from: note.selection.from, to: note.selection.to, reason: note.reason, href: `${contractHref}/notes#note-${note.id}`,
  } : undefined
  const markerAnnotation = target.marker && target.clause && organisation.role !== "reader"
    ? unfilledMarkerEvidence(contract.draft.clauses[target.clause])[target.marker - 1] : undefined
  const referenceAnnotation = target.missingReference && target.clause && organisation.role !== "reader" &&
    !contract.draft.order.includes(target.missingReference) &&
    references(contract.draft.clauses[target.clause]).some(reference => targetClause(reference) === target.missingReference)
    ? target.missingReference : undefined
  const canEdit = !fixed && contract.canEdit
  const starter = canEdit ? findStarterVersion(contract.starterId, contract.starterVersion) : undefined
  const questions = canEdit ? savedDraftingQuestions(contract) : []
  const [decisions, scheduleEvidence, unsettledAnswers, experience, modelChat] = await Promise.all([
    canEdit ? listDraftingDecisions(pool, scope).catch(() => undefined) : undefined,
    canEdit ? listDraftingScheduleEvidence(pool, scope, contract.revision, {
      includeInspection: questions.some(question => question.id === inspectionPeriodQuestion),
    }).catch(() => undefined) : undefined,
    canEdit ? listUnsettledAnswers(pool, scope).catch(() => undefined) : undefined,
    canEdit ? manageCompanyExperience(pool, scope, { action: "read", revision: contract.revision }).catch(() => undefined) : undefined,
    canEdit ? modelChatOptions(pool, scope).catch(() => undefined) : undefined,
  ])
  const draftingGuidance = questions.length || decisions?.length ? {
    preferenceKey: "crossclause:question-level:" + identity.actor.id + ":" + contractHref,
    questions,
    decisions: decisions ?? [],
    scheduleEvidence,
    unsettledAnswers,
    actions: decisions && Object.fromEntries(questions.map(question => [question.id,
      saveDraftingDecision.bind(null, organisationId, projectId, contractId, question.id, randomUUID()),
    ])),
  } : undefined

  const tabOrganisation = organisationId.toLowerCase()
  const tab = readContractTab(contractLink(contractHref, { revision: target.revision }), tabOrganisation)
  if (!tab) notFound()

  return <ContractWorkspace key={contractLink(contractHref, target)} initial={contract.draft} stored={{
    appearanceKey: "crossclause:editor-appearance:" + identity.actor.id,
    positionKey: "crossclause:tab-position:" + identity.actor.id + ":" + tab.href,
    title: contract.title,
    organisation: organisation.name,
    project: project.name,
    governingLaw: governingLawName(contract.governingLaw),
    reviewDates: contract.reviewDates,
    briefRole: contract.draftingBrief.ourRole ?? null,
    letterhead: contract.letterhead,
    origin: identity.runtime.origin,
    contractHref,
    actorId: identity.actor.id,
    tabs: {
      organisationId: tabOrganisation,
      storageKey: contractTabStorageKey(identity.actor.id, tabOrganisation),
      current: { href: tab.href, title: contract.title, projectName: project.name, revision: tab.revision },
    },
    projectHref,
    projectSearchHref: project.archivedAt ? undefined : `/workspace/${organisationId}/search?project=${projectId}`,
    versionsHref: contractHref + "/versions",
    dealHref: canEdit && process.env.CROSSCLAUSE_DEAL_CONSISTENCY === "1" ? contractHref + "/deal-consistency" : undefined,
    negotiationHref: canEdit && process.env.CROSSCLAUSE_NEGOTIATION === "1" ? contractHref + "/negotiation" : undefined,
    copySubstitutions,
    chatHref: canEdit && documentConversationsEnabled() ? contractHref + "/chat" : undefined,
    onlineResearch: canEdit && documentConversationsEnabled() && process.env.CROSSCLAUSE_ONLINE_RESEARCH === "1",
    initialExperience: experience?.status === "ready" ? experience : undefined,
    manageExperience: canEdit ? companyExperience.bind(null, organisationId, projectId, contractId) : undefined,
    loadScenarioBasis: canEdit ? scenarioBasis.bind(null, organisationId, projectId, contractId) : undefined,
    contractTests: canEdit ? contractTest.bind(null, organisationId, projectId, contractId, identity.actor.id) : undefined,
    extractMemory: modelChat?.memoryExtraction
      ? reviewMemory.bind(null, organisationId, projectId, contractId, identity.actor.id) : undefined,
    agentTarget: canEdit && documentConversationsEnabled() ? { organisationId, projectId, contractId } : undefined,
    modelChat,
    decideScenario: modelChat?.semanticReview && modelChat.purposes.includes("drafting")
      ? confirmScenarioDecision.bind(null, organisationId, projectId, contractId) : undefined,
    reviewScenario: modelChat?.semanticReview ? reviewScenario.bind(null, organisationId, projectId, contractId) : undefined,
    generateScenario: modelChat?.experienceGenerator ? generateScenario.bind(null, organisationId, projectId, contractId) : undefined,
    variableSources: canEdit ? {
      snapshotLabels: contractHref + "/versions/labels",
      companyDetails: organisation.role === "owner" ? contractHref + "/settings/company-names?include=details" : undefined,
      companyPaymentTerms: organisation.role === "owner" ? contractHref + "/settings/company-names?include=payment" : undefined,
      partyNames: contractHref + "/settings/party-names",
      transactionTerms: contractHref + "/settings/transaction-terms",
      projectClientNames: contractHref + "/settings/project-client-names",
    } : undefined,
    referencesHref: fixed ? undefined : contractHref + "/references",
    projectMap: fixed ? undefined : { id: `${projectId}/${contractId}`.toLowerCase(), href: projectHref + "/map", data: projectHref + "/map/data" },
    menu: workspaceMenu(await getTranslations("workspaceMenu"), organisation, project).projectMenu,
    menuHidden: (await cookies()).get(editorMenuCookie)?.value === "hidden",
    draftingGuidance,
    integrityStarter: starter && { title: starter.title, version: starter.version, clauses: starter.clauses },
    notesHref: !fixed && organisation.role !== "reader" ? contractHref + "/notes" : undefined,
    rationaleHref: !fixed && organisation.role !== "reader" ? contractHref + "/rationale" : undefined,
    proposalsHref: organisation.role !== "reader" ? contractHref + "/proposals" : undefined,
    revision: contract.revision,
    savedAt: contract.savedAt.toISOString(),
    fixed,
    linkedClause: target.clause,
    noteAnnotation: annotation,
    quoteAnnotation: target.range,
    markerAnnotation,
    referenceAnnotation,
    canEdit,
    canExport: contract.canExport,
    paginatedPreview: Boolean(pdfRendererSocket()),
    save: canEdit ? writeContract.bind(null, organisationId, projectId, contractId, identity.actor.id) : undefined,
  }} />
}
