// SPDX-License-Identifier: AGPL-3.0-only
import { draftingQuestionCopy } from "@/lib/drafting-questions"
import { randomUUID } from "node:crypto"
import type { ChangeObject } from "diff"
import { diffClauseWording } from "@/lib/clause-wording-diff"
import Link from "next/link"
import { integritySnapshotQuery, parseIntegrityRulesVersion } from "@/lib/draft-integrity"
import { notFound } from "next/navigation"
import { NextIntlClientProvider, useFormatter, useTranslations } from "next-intl"
import { getFormatter, getMessages, getTranslations } from "next-intl/server"
import { ArrowLeft } from "lucide-react"
import { workspaceIdentity } from "@/app/_identity"
import { IdentityUnavailable } from "@/components/identity-shell"
import { WorkspaceShell } from "@/app/workspace/_shell"
import { NameForm } from "@/components/name-form"
import { buttonVariants } from "@/components/ui/button"
import { targetTitle, type OrderedDraft } from "@/lib/contract"
import type { RevisionLetterhead } from "@/lib/letterheads"
import { governingLawName, type GoverningLaw } from "@/lib/governing-law"
import { draftingBriefFields, draftingBriefFieldState, type DraftingBrief, type DraftingBriefField } from "@/lib/drafting-brief"
import { compareSnapshots, snapshotNameLimit } from "@/lib/snapshots"
import { findStarterVersion } from "@/lib/starter-templates"
import { listSchedulesOmittedFromCopy, type LinkedScheduleSnapshot } from "@/server/snapshot-schedules"
import { listContractSnapshots } from "@/server/contract-snapshots"
import { listSnapshotDisplayLabels } from "@/server/snapshot-display-labels"
import { listContractEditGroups } from "@/server/contract-edit-history"
import { readComparisonRationale } from "@/server/clause-rationale"
import { contractLink, contractRevisionNumber } from "@/lib/contract-links"
import { contractTitleLimit, listContractRevisions, readContract } from "@/server/contracts"
import { readSnapshotDraftingQuestions, snapshotDraftingQuestionPrompts } from "@/server/drafting-decisions"
import { listSnapshotReviewRequests } from "@/server/snapshot-review-requests"
import { listSigningDeclarations, type SigningDeclaration } from "@/server/snapshot-signing"
import { readOrganisation, validUuid } from "@/server/organisations"
import { listEditableProjects } from "@/server/projects"
import { draftTextVariables, sameTextVariable } from "@/lib/text-variables"
import { approveSnapshotReview, changeSnapshotLabel, declareSnapshotSigned, duplicateSnapshot, loadCopyScheduleCandidates, nameSnapshot, requestSnapshotReview, restoreSnapshot, returnSnapshotReview, undoRevision } from "./actions"
import { ReviewDecisionForm } from "./review-decision-form"
import { ReviewRequestForm } from "./review-request-form"
import { RestoreSnapshotForm } from "./restore-form"
import { SigningForm } from "./signing-form"
import { UndoPreview } from "./undo-preview"
import { SnapshotCopyForm } from "./snapshot-copy-form"
import { ContractEditHistory } from "./edit-history"
import { FindingLabel } from "../finding-label"
import { ComparisonRationale } from "./comparison-rationale"

// The copied title is saved with the contract, so it does not follow the interface language.
const copySuffix = " (copy)"

function comparisonWording(text: string, parts: readonly ChangeObject<string>[] | undefined, side: "earlier" | "later", empty: string) {
  if (!text) return empty
  if (!parts) return text
  return parts.map((part, index) => {
    if (part.removed) return side === "earlier" ? <del key={index}>{part.value}</del> : null
    if (part.added) return side === "later" ? <ins key={index}>{part.value}</ins> : null
    return part.value
  })
}

function changedDraftVariables(before: OrderedDraft, after: OrderedDraft) {
  const previous = draftTextVariables(before)
  const current = draftTextVariables(after)
  return Array.from(new Set([...previous.keys(), ...current.keys()])).flatMap(id => {
    const earlier = previous.get(id)
    const later = current.get(id)
    return earlier && sameTextVariable(earlier, later) ? [] : [{ id, earlier, later }]
  })
}

function SigningDetails({ item }: { item: SigningDeclaration }) {
  const t = useTranslations("versionHistory")
  const format = useFormatter()
  return <>
    <p>{t.rich("declaredSigned", {
      date: format.dateTime(new Date(item.signedOn), { dateStyle: "medium" }),
      time: text => <time dateTime={item.signedOn}>{text}</time>,
    })}</p>
    <p className="clause-note-body">{item.explanation}</p>
    <span className="discussion-author">{item.author} · <time dateTime={item.declaredAt.toISOString()}>
      {format.dateTime(item.declaredAt, { dateStyle: "medium", timeStyle: "short" })} UTC
    </time></span>
  </>
}

function OmittedSchedules({ entries, review = false }: { entries: readonly LinkedScheduleSnapshot[]; review?: boolean }) {
  const t = useTranslations("versionHistory")
  const copyText = useTranslations("snapshotCopy")
  if (!entries.length) return null
  return <section aria-label={t(review ? "sourceSchedules" : "omittedSchedules")}>
    <p>{t(review ? "sourceSchedulesHelp" : "omittedSchedulesHelp")}</p>
    <ul className="list-disc ps-5">{entries.map(schedule => <li key={`${schedule.contractId}:${schedule.snapshotId}`}>
      {copyText("scheduleOption", schedule)}
    </li>)}</ul>
  </section>
}

function revisionNumber(value: string | string[] | undefined) {
  if (value === undefined) return undefined
  const revision = contractRevisionNumber(value)
  if (revision === null) notFound()
  return revision
}

export default async function VersionsPage({ params, searchParams }: {
  params: Promise<{ organisationId: string; projectId: string; contractId: string }>
  searchParams: Promise<{ nameRevision?: string | string[]; before?: string | string[]; compare?: string | string[]; against?: string | string[]; undo?: string | string[]; copy?: string | string[]; history?: string | string[] }>
}) {
  const { organisationId, projectId, contractId } = await params
  const identity = await workspaceIdentity(organisationId)
  if (!identity) return <IdentityUnavailable />
  if (![organisationId, projectId, contractId].every(validUuid)) notFound()

  const query = await searchParams
  const nameRevision = revisionNumber(query.nameRevision)
  const before = revisionNumber(query.before)
  const showingEdits = query.history === "edits"
  const showNamedFirst = nameRevision !== undefined || query.history === "named"
  const copyId = query.copy
  if (copyId !== undefined && (typeof copyId !== "string" || !validUuid(copyId))) notFound()
  const compare = revisionNumber(query.compare)
  const against = revisionNumber(query.against)
  const undo = revisionNumber(query.undo)
  if (undo === 1 || (against !== undefined && compare === undefined)) notFound()
  const scope = { organisationId, projectId, contractId, actorId: identity.actor.id }
  const pool = identity.runtime.applicationPool
  const history = await Promise.all([
    readContract(pool, scope),
    listContractRevisions(pool, scope, showingEdits ? undefined : before),
    compare === undefined ? null : readContract(pool, scope, compare),
    listContractSnapshots(pool, scope),
    listSigningDeclarations(pool, scope),
    against === undefined ? null : readContract(pool, scope, against),
    listSnapshotReviewRequests(pool, scope),
    readOrganisation(pool, scope), listSnapshotDisplayLabels(pool, scope),
    showingEdits ? listContractEditGroups(pool, scope, before) : null,
  ]).catch(() => null)
  if (!history) return <IdentityUnavailable />
  const [head, { revisions, olderThan }, selected, snapshots, signing, target, reviewRequests, organisation, labels, editHistory] = history
  if (!head || (compare !== undefined && !selected) || (against !== undefined && !target)) notFound()
  if (nameRevision !== undefined && (!head.canEdit || nameRevision > head.revision ||
    compare !== undefined || undo !== undefined || copyId !== undefined || showingEdits || before !== undefined)) notFound()
  let undoPreview = null
  if (undo !== undefined) {
    if (!head.canEdit || undo > head.revision) notFound()
    const source = await Promise.all([readContract(pool, scope, undo - 1), readContract(pool, scope, undo)])
      .catch(() => undefined)
    if (!source) return <IdentityUnavailable />
    const [previous, changed] = source
    if (!previous?.canEdit || !changed?.canEdit) notFound()
    undoPreview = <UndoPreview revision={undo} currentRevision={head.revision} previous={previous.draft}
      changed={changed.draft} current={head.draft} starter={findStarterVersion(head.starterId, head.starterVersion)}
      action={undoRevision.bind(null, organisationId, projectId, contractId, randomUUID(), head.revision, undo)} />
  }

  const contractHref = `/workspace/${organisationId}/projects/${projectId}/contracts/${contractId}`
  const versionsHref = contractHref + "/versions"
  const comparison = target ?? head
  const lawChanged = selected && (selected.governingLaw?.code !== comparison.governingLaw?.code ||
    selected.governingLaw?.customName !== comparison.governingLaw?.customName)
  const letterheadChanged = selected && (selected.letterhead?.id !== comparison.letterhead?.id ||
    selected.letterhead?.version !== comparison.letterhead?.version)
  const reviewDatesChanged = selected && (selected.reviewDates.execution !== comparison.reviewDates.execution ||
    selected.reviewDates.assessment !== comparison.reviewDates.assessment)
  const changedBriefFields = selected?.canEdit && comparison.canEdit
    ? draftingBriefFields.filter(({ name }) => selected.draftingBrief[name] !== comparison.draftingBrief[name] ||
      draftingBriefFieldState(selected.draftingBrief, name) !== draftingBriefFieldState(comparison.draftingBrief, name))
    : []
  const [earlier, later] = selected && selected.revision > comparison.revision
    ? [comparison, selected]
    : [selected, comparison]
  const changes = earlier ? compareSnapshots(earlier.draft, later.draft) : []
  const variableChanges = earlier ? changedDraftVariables(earlier.draft, later.draft) : []
  const comparisonRevisions = Array.from(new Set([
    head.revision, comparison.revision, ...revisions.map(item => item.revision), ...snapshots.map(item => item.revision),
  ])).sort((left, right) => right - left)
  const rationaleClauses = changes.filter(change => change.kinds.some(kind => kind !== "Moved")).map(change => change.id)
  const [revisionSearch, labelText, comparisonText, decisionText, editHistoryText, rationaleText, rationalePreviews] = await Promise.all([
    getTranslations("revisionSearch"), getTranslations("snapshotLabels"), getTranslations("revisionComparison"),
    getTranslations("draftingDecisions.history"),
    getTranslations("editHistory"), getTranslations("clauseRationale"),
    earlier && organisation && organisation.role !== "reader" && rationaleClauses.length
      ? readComparisonRationale(pool, scope, earlier.revision, later.revision, rationaleClauses).catch(() => null) : undefined,
  ])
  const [companyText, copyText, t, actionText, reviewText, compareText, checkText, letterheadText, briefText, statusText, format] = await Promise.all([
    getTranslations("contractCompanyProfile"), getTranslations("snapshotCopy"), getTranslations("versionHistory"),
    getTranslations("versionActions"), getTranslations("versionReview"), getTranslations("versionCompare"),
    getTranslations("draftCheck"), getTranslations("contractLetterhead"), getTranslations("draftingBrief"),
    getTranslations("workspaceSearch.reviewStatus"), getFormatter(),
  ])
  const savedTime = (at: Date) => format.dateTime(at, { dateStyle: "medium", timeStyle: "short" }) + " UTC"
  const reviewDate = (date: string | null) => date
    ? <time dateTime={date}>{format.dateTime(new Date(date), { dateStyle: "medium" })}</time> : compareText("datePending")
  const layoutName = (letterhead: RevisionLetterhead | null) => letterhead
    ? compareText("letterhead", { name: letterhead.name, version: letterhead.version }) : letterheadText("plain")
  const lawForComparison = (law: GoverningLaw | null) => law?.code === "other"
    ? compareText("otherLaw", { name: law.customName }) : governingLawName(law) ?? checkText("lawPending")
  const briefValue = (brief: DraftingBrief, name: DraftingBriefField) => {
    const state = draftingBriefFieldState(brief, name)
    if (state !== "recorded") return briefText(`statuses.${state}`)
    return name === "paymentTiming" ? briefText(`paymentTimings.${brief[name]}`) : brief[name]
  }
  const revisionToName = nameRevision ?? selected?.revision ?? head.revision
  const starterName = findStarterVersion(head.starterId, head.starterVersion)?.title ?? head.starterId
  const defaultCopyTitle = head.title.length + copySuffix.length <= contractTitleLimit ? head.title + copySuffix : head.title

  const copySchedules = head.canEdit && snapshots.length > 0
    ? await listSchedulesOmittedFromCopy(pool, scope, copyId ? [copyId] : snapshots.map(snapshot => snapshot.id)).catch(() => undefined)
    : undefined

  if (copyId !== undefined) {
    const source = snapshots.find(snapshot => snapshot.id === copyId.toLowerCase())
    if (!source || !head.canEdit) notFound()
    const copyDetails = await Promise.all([
      readContract(pool, scope, source.revision), listEditableProjects(pool, scope), getMessages(),
    ]).catch(() => undefined)
    if (!copyDetails) return <IdentityUnavailable />
    const [saved, projects, { snapshotCopy, versionActions }] = copyDetails
    if (!saved?.canEdit) notFound()
    const sourceProject = projects.find(project => project.id === projectId.toLowerCase())
    if (!sourceProject) notFound()
    const copyRequestId = randomUUID()
    return <WorkspaceShell organisationId={organisationId} projectId={projectId}>
      <Link href={versionsHref + "#snapshot-" + source.id} className="workspace-back">
        <ArrowLeft size={16} aria-hidden="true" /> {decisionText("back")}
      </Link>
      <header className="workspace-intro"><h1>{t("createCopy")}</h1><p>{source.name} · {t("revision", { revision: source.revision })}</p></header>
      {copySchedules ? <>
        <OmittedSchedules entries={copySchedules.get(source.id) ?? []} review />
        <NextIntlClientProvider messages={{ snapshotCopy, versionActions }}>
          <SnapshotCopyForm key={source.id} initialName={defaultCopyTitle} nameLimit={contractTitleLimit}
            projects={projects} defaultProject={sourceProject.id} requestId={copyRequestId}
            variables={Array.from(draftTextVariables(saved.draft).values())}
            loadSchedules={loadCopyScheduleCandidates.bind(null, organisationId, projectId, contractId, source.id)}
            action={duplicateSnapshot.bind(null, organisationId, projectId, contractId, source.id, copyRequestId, true)} />
        </NextIntlClientProvider>
      </> : <p role="status">{t("schedulesUnavailable")}</p>}
    </WorkspaceShell>
  }

  const [questionsByRevision, questionText, catalogue] = await Promise.all([
    head.canEdit && organisation?.role === "owner"
      ? Promise.all([...reviewRequests.values()].filter(request => request.canDecide && request.outcome === null).map(async request => {
        const saved = head.revision === request.revision ? Promise.resolve(head)
          : readContract(pool, scope, request.revision, { requireEdit: true })
        const questions = await saved.then(contract => contract
          ? readSnapshotDraftingQuestions(pool, scope, request.revision, snapshotDraftingQuestionPrompts(contract)) : undefined)
          .catch(() => null)
        return [request.revision, questions] as const
      })).then(entries => new Map(entries)) : undefined,
    getTranslations("draftingDecisions"), getTranslations("questionCatalogue"),
  ])

  const [fileText, { versionActions, versionReview, versionUndo }] = await Promise.all([getTranslations("editorFile"), getMessages()])

  return <WorkspaceShell organisationId={organisationId} projectId={projectId}><NextIntlClientProvider messages={{ versionActions, versionReview, versionUndo }}>
    <Link href={contractHref} className="workspace-back"><ArrowLeft size={16} aria-hidden="true" /> {t("back")}</Link>
    <header className="workspace-intro">
      <h1>{head.title}</h1>
      {starterName && <p>{t("starter", { name: starterName, version: head.starterVersion ?? "" })}</p>}
      {head.canExport && <a className="stored-project-link" href={contractHref + "/decisions"}>{decisionText("title")}</a>}
    </header>
    <section className="workspace-projects" aria-labelledby="named-snapshots-title">
      <h2 id="named-snapshots-title">{t("snapshots")}</h2>
      {head.canEdit && <NameForm
        action={nameSnapshot.bind(null, organisationId, projectId, contractId, randomUUID(), revisionToName, showNamedFirst)}
        label={t("snapshotName", { revision: revisionToName })} createLabel={t("saveSnapshot")}
        pendingLabel={actionText("creating")} nameLimit={snapshotNameLimit} inputId="item-name" />}
      {snapshots.length ? <ul className="organisation-list">
        {snapshots.map(snapshot => {
          const [current, ...earlier] = signing.get(snapshot.id) ?? []
          const review = reviewRequests.get(snapshot.revision)
          const approved = review?.outcome === "approved"
          const questions = questionsByRevision?.get(snapshot.revision)
          const history = labels.get(snapshot.id) ?? []
          const label = history[0]?.label ?? snapshot.name
          const labelVersion = history[0]?.version ?? 0
          const declarationId = randomUUID()
          return <li key={snapshot.id} id={`snapshot-${snapshot.id}`} className="version-row snapshot-version">
            <div className="organisation-title">
              <strong>{label}</strong>
              {label !== snapshot.name && <span>{labelText("original", { name: snapshot.name })}</span>}
              <span>{t("revision", { revision: snapshot.revision })} · <time dateTime={snapshot.namedAt.toISOString()}>{savedTime(snapshot.namedAt)}</time></span>
              {head.canEdit && <details className="snapshot-copy-form">
                <summary>{labelText("change")}</summary>
                <NameForm key={labelVersion} label={labelText("field")} initialName={label} nameLimit={snapshotNameLimit}
                  createLabel={labelText("save")} pendingLabel={labelText("saving")}
                  action={changeSnapshotLabel.bind(null, organisationId, projectId, contractId, snapshot.id, randomUUID(), labelVersion)} />
              </details>}
              {history.length > 0 && <details className="snapshot-copy-form">
                <summary>{labelText("history")}</summary>
                <ol className="discussion-history">
                  {history.map((item, index) => <li key={item.version}>
                    <p><strong>{item.label}</strong> · {item.author} ·{" "}
                      <time dateTime={item.recordedAt.toISOString()}>{savedTime(item.recordedAt)}</time>
                    </p>
                    <p>{labelText("previous", { label: history[index + 1]?.label ?? snapshot.name })}</p>
                  </li>)}
                </ol>
              </details>}
              {review?.snapshotId === snapshot.id && <>
                <p><strong>{statusText(review.outcome ?? "pending")}</strong>
                  {" · "}{reviewText("submittedBy", { author: review.author })} ·{" "}
                  <time dateTime={review.submittedAt.toISOString()}>{savedTime(review.submittedAt)}</time>
                </p>
                {review.submittedByViewer && <p>{reviewText("submittedByYou")}</p>}
                {review.decidedAt ? <>
                  <p className="clause-note-body">{review.reason}</p>
                  <span className="discussion-author">{reviewText(approved ? "approvedBy" : "returnedBy", { author: review.decidedBy ?? "" })} ·{" "}
                    <time dateTime={review.decidedAt.toISOString()}>{savedTime(review.decidedAt)}</time>
                  </span>
                  {approved && <p>{reviewText("rulesVersion", { version: review.rulesVersion ?? "" })}</p>}
                  {approved && review.exceptions.length > 0 && <details>
                    <summary>{reviewText("acceptedRisks", { count: review.exceptions.length })}</summary>
                    <ul>{review.exceptions.map(exception => <li key={exception.finding}>
                      <Link href={`${contractHref}/checks?${integritySnapshotQuery(snapshot.id, parseIntegrityRulesVersion(review.rulesVersion) ?? undefined)}#${encodeURIComponent("finding-" + exception.finding)}`}>
                        <FindingLabel finding={{ id: exception.finding, label: exception.label }} /> · {exception.heading}
                      </Link>
                    </li>)}</ul>
                  </details>}
                </> : review.canDecide && <>
                  <ReviewDecisionForm mode="return" action={returnSnapshotReview.bind(null,
                    organisationId, projectId, contractId, snapshot.id)} />
                  {questions === null ? <p role="status">{questionText("review.unavailable")}</p>
                    : questions && (questions.outstanding.length ? <details className="snapshot-copy-form">
                      <summary>{questionText("review.summary", { count: questions.outstanding.length })}</summary>
                      <ul className="discussion-history">
                        {questions.outstanding.map(question => <li key={question.id}>
                          <p><strong>{draftingQuestionCopy(question, "text", questionText, catalogue)}</strong></p>
                          <p>{questionText(question.status === "needsReview" ? "needsReview" : `review.${question.status}`)} · {question.projectTemplateField ? briefText(`fields.${question.projectTemplateField}`) : question.heading}</p>
                        </li>)}
                      </ul>
                      <Link href={`${contractHref}/checks?${integritySnapshotQuery(snapshot.id)}#review-questions-title`}>
                        {questionText("review.details")}
                      </Link>
                    </details> : <p>{questionText(questions.hasPrompts ? "review.empty" : "review.noPrompts")}</p>)}
                  <ReviewDecisionForm mode="approve" action={approveSnapshotReview.bind(null,
                    organisationId, projectId, contractId, snapshot.id)} />
                </>}
              </>}
              {review && review.snapshotId !== snapshot.id &&
                <Link href={`${versionsHref}#snapshot-${review.snapshotId}`}>{reviewText("requestFor", { revision: review.revision })}</Link>}
              {current && <SigningDetails item={current} />}
              {earlier.length > 0 && <details className="snapshot-signing-form">
                <summary>{t("earlierDeclarations")}</summary>
                <ol className="discussion-history">
                  {earlier.map(item => <li key={item.id}><SigningDetails item={item} /></li>)}
                </ol>
              </details>}
              {head.canEdit && <SigningForm key={current?.id ?? snapshot.id} declaration={current}
                action={declareSnapshotSigned.bind(null, organisationId, projectId, contractId, snapshot.id, declarationId, current?.id ?? null)} />}
              {head.canEdit && <details className="snapshot-copy-form">
                <summary aria-label={t("createDraftFrom", { name: label })}>{t("createDraft")}</summary>
                <p>{t("createDraftHelp")}</p>
                {copySchedules ? <>
                  <OmittedSchedules entries={copySchedules.get(snapshot.id) ?? []} />
                  <NameForm action={duplicateSnapshot.bind(null, organisationId, projectId, contractId, snapshot.id, randomUUID(), false)}
                    label={actionText("copy.title")} createLabel={actionText("copy.submit")} pendingLabel={actionText("creating")}
                    nameLimit={contractTitleLimit} initialName={defaultCopyTitle} />
                </> : <p role="status">{t("schedulesUnavailable")}</p>}
                <Link className="workspace-back" href={versionsHref + "?copy=" + snapshot.id}>{copyText("reviewOptions")}</Link>
              </details>}
            </div>
            <div className="version-actions">
              <Link href={contractLink(contractHref, { revision: snapshot.revision })} aria-label={t("openSnapshot", { name: label })}>{t("open")}</Link>
              <Link href={`${versionsHref}?compare=${snapshot.revision}`} aria-label={t("compareSnapshot", { name: label })}>{t("compare")}</Link>
              <Link href={`${versionsHref}/${snapshot.id}/schedules`} aria-label={t("schedulesFor", { name: label })}>{t("schedules")}</Link>
              {head.canExport && <Link href={`${versionsHref}/${snapshot.id}/print`}
                aria-label={t("printViewFor", { name: label })}>{t("printView")}</Link>}
              {head.canExport && <a href={`${versionsHref}/${snapshot.id}/rationale`} download
                aria-label={rationaleText("downloadSnapshot", { name: label })}>{rationaleText("download")}</a>}
              {(head.canExport || organisation?.role === "reviewer") && <Link href={`${contractHref}/checks?snapshot=${snapshot.id}`}
                aria-label={t("checkIntegrityOf", { name: label })}>{t("checkIntegrity")}</Link>}
              {head.canEdit && <Link href={`/workspace/${organisationId}/projects/${projectId}/templates/project?${new URLSearchParams({
                contract: contractId, snapshot: snapshot.id,
              })}`} aria-label={t("outlineFrom", { name: label })}>{t("useOutline")}</Link>}
              {head.canEdit && !review && <ReviewRequestForm
                action={requestSnapshotReview.bind(null, organisationId, projectId, contractId, snapshot.id)} />}
              {head.canEdit && <RestoreSnapshotForm name={label}
                action={restoreSnapshot.bind(null, organisationId, projectId, contractId, snapshot.id, randomUUID(), head.revision)} />}
            </div>
          </li>
        })}
      </ul> : <p className="projects-empty">{t("noSnapshots")}</p>}
    </section>
    {undoPreview}
    {editHistory ? <ContractEditHistory history={editHistory} contractHref={contractHref} versionsHref={versionsHref} actorId={identity.actor.id}
      before={before} compare={compare} against={against} /> : <section className="workspace-projects" aria-labelledby="version-history-title">
      <h2 id="version-history-title">{t("title")}</h2>
      <details className="individual-revisions" open={!showNamedFirst}>
        <summary>{fileText("savedRevisions")}</summary>
        <Link className="workspace-back" href={versionsHref + "?history=edits#edit-history-title"}>{editHistoryText("open")}</Link>
        {revisions.length > 0 ? <ul className="organisation-list">
          {revisions.map(revision => <li key={revision.revision} id={"revision-" + revision.revision} className="version-row">
            <div className="organisation-title">
              <strong>{t(revision.revision === head.revision ? "currentRevision" : "revision", { revision: revision.revision })}</strong>
              <span>
                {revision.authorId === identity.actor.id ? editHistoryText("you", { name: revision.authorName }) : revision.authorName} ·{" "}
                <time dateTime={revision.savedAt.toISOString()}>{savedTime(revision.savedAt)}</time>
              </span>
              {revision.restoredFrom !== null && <span>{editHistoryText("restored", { revision: revision.restoredFrom })}</span>}
              {revision.undoesRevision !== null &&
                <Link href={contractLink(contractHref, { revision: revision.undoesRevision })}>
                  {t("reverses", { revision: revision.undoesRevision })}
                </Link>}
            </div>
            <div className="version-actions">
              <Link href={contractLink(contractHref, { revision: revision.revision })}
                aria-label={t("openRevision", { revision: revision.revision })}>{t("open")}</Link>
              <Link href={`${versionsHref}/search?revision=${revision.revision}`} prefetch={false}
                aria-label={revisionSearch("open", { revision: revision.revision })}>{revisionSearch("link")}</Link>
              {revision.revision !== head.revision &&
                <Link href={`${versionsHref}?compare=${revision.revision}${before ? "&before=" + before : ""}`}
                  aria-current={compare === revision.revision && against === undefined ? "location" : undefined}
                  aria-label={t("compareRevision", { revision: revision.revision })}>{t("compare")}</Link>}
              {revision.revision > 1 && <Link
                href={`${versionsHref}?compare=${revision.revision - 1}&against=${revision.revision}${before ? "&before=" + before : ""}#version-comparison-title`}
                aria-current={compare === revision.revision - 1 && against === revision.revision ? "location" : undefined}
                aria-label={t("changesIn", { revision: revision.revision })}>
                {t("changes")}
              </Link>}
              {head.canEdit && revision.revision > 1 &&
                <Link href={versionsHref + "?undo=" + revision.revision + (before ? "&before=" + before : "") + "#historical-undo-title"}
                  aria-label={t("previewUndoOf", { revision: revision.revision })}>{t("previewUndo")}</Link>}
            </div>
          </li>)}
        </ul> : <p className="projects-empty">{t("noRevisions")}</p>}
        {(before || olderThan) && <nav className="revision-navigation" aria-label={t("pages")}>
          {before && <Link href={versionsHref}>{t("newest")}</Link>}
          {olderThan && <Link href={`${versionsHref}?before=${olderThan}`}>{t("older")}</Link>}
        </nav>}
      </details>
    </section>}

    {selected && <section className="workspace-projects snapshot-comparison" aria-labelledby="version-comparison-title">
      <h2 id="version-comparison-title">{compareText("title", { revision: selected.revision, other: comparison.revision })}</h2>
      <form className="version-comparison-form">
        <input type="hidden" name="compare" value={selected.revision} />
        {showingEdits && <input type="hidden" name="history" value="edits" />}
        {before && <input type="hidden" name="before" value={before} />}
        <div className="identity-input">
          <label htmlFor="compare-against">{compareText("against")}</label>
          <select id="compare-against" name="against" defaultValue={against ?? head.revision}>
            {comparisonRevisions.map(revision => <option key={revision} value={revision}>
              {compareText(revision === head.revision ? "currentRevision" : "revision", { revision })}
            </option>)}
          </select>
        </div>
        <button type="submit" className={buttonVariants({ variant: "outline" })}>{compareText("submit")}</button>
      </form>
      {lawChanged && <section aria-labelledby="comparison-governing-law">
        <h3 id="comparison-governing-law">{editHistoryText("settings.governingLaw")}</h3>
        <dl className="snapshot-text">
          <div><dt>{compareText("revision", { revision: selected.revision })}</dt><dd>{lawForComparison(selected.governingLaw)}</dd></div>
          <div><dt>{compareText("revision", { revision: comparison.revision })}</dt><dd>{lawForComparison(comparison.governingLaw)}</dd></div>
        </dl>
      </section>}
      {letterheadChanged && <section aria-labelledby="comparison-client-layout">
        <h3 id="comparison-client-layout">{editHistoryText("settings.letterhead")}</h3>
        <dl className="snapshot-text">
          <div><dt>{compareText("revision", { revision: selected.revision })}</dt><dd>{layoutName(selected.letterhead)}</dd></div>
          <div><dt>{compareText("revision", { revision: comparison.revision })}</dt><dd>{layoutName(comparison.letterhead)}</dd></div>
        </dl>
      </section>}
      {selected && organisation?.role === "owner" && selected.companyProfileVersion !== comparison.companyProfileVersion &&
        <section aria-labelledby="comparison-company-profile">
          <h3 id="comparison-company-profile">{companyText("changed")}</h3>
          <dl className="snapshot-text">
            {[selected, comparison].map(({ revision, companyProfileVersion }) => <div key={revision}>
              <dt>{companyText("revision", { revision })}</dt>
              <dd>{companyProfileVersion === null ? companyText("open") :
                companyText("version", { version: companyProfileVersion })}</dd>
            </div>)}
          </dl>
        </section>}
      {reviewDatesChanged && <section aria-labelledby="comparison-review-dates">
        <h3 id="comparison-review-dates">{editHistoryText("settings.reviewDates")}</h3>
        <div className="snapshot-text">
          {[selected, comparison].map(({ revision, reviewDates }) => <div key={revision}>
            <h4>{compareText("revision", { revision })}</h4>
            <dl>
              <dt>{checkText("execution")}</dt>
              <dd>{reviewDate(reviewDates.execution)}</dd>
              <dt>{checkText("assessment")}</dt>
              <dd>{reviewDate(reviewDates.assessment)}</dd>
            </dl>
          </div>)}
        </div>
      </section>}
      {changedBriefFields.length > 0 && <section aria-labelledby="comparison-drafting-brief">
        <h3 id="comparison-drafting-brief">{editHistoryText("settings.draftingBrief")}</h3>
        <div className="snapshot-text">
          {[selected, comparison].map(({ revision, draftingBrief }) => <div key={revision}>
            <h4>{compareText("revision", { revision })}</h4>
            <dl>
              {changedBriefFields.map(({ name }) => <div key={name}>
                <dt>{briefText(`fields.${name}`)}</dt><dd>{briefValue(draftingBrief, name)}</dd>
              </div>)}
            </dl>
          </div>)}
        </div>
      </section>}
      {earlier && variableChanges.length > 0 && <section aria-labelledby="comparison-variables">
        <h3 id="comparison-variables">{comparisonText("variablesChanged")}</h3>
        <ul className="organisation-list">
          {variableChanges.map(({ id, earlier: previous, later: current }) => <li key={id}>
            <div className="snapshot-text">
              <div>
                <h4>{compareText("revision", { revision: earlier.revision })}</h4>
                {previous
                  ? <dl><dt>{previous.name}</dt><dd>{previous.value}</dd></dl>
                  : <p>{comparisonText("variableAbsent")}</p>}
              </div>
              <div>
                <h4>{compareText("revision", { revision: later.revision })}</h4>
                {current
                  ? <dl><dt>{current.name}</dt><dd>{current.value}</dd></dl>
                  : <p>{comparisonText("variableAbsent")}</p>}
              </div>
            </div>
          </li>)}
        </ul>
      </section>}
      {rationalePreviews === null && <p role="status">{rationaleText("comparisonUnavailable")}</p>}
      {changes.length === 0 && <p className="projects-empty">{compareText("matches")}</p>}
      {changes.map(change => {
        const before = change.previous
        const after = change.current
        const edited = change.kinds.includes("Edited")
        const rationale = rationalePreviews?.get(change.id)
        const previousTitle = earlier && before && after ? targetTitle(change.id, earlier.draft.clauses) : undefined
        const headingChanged = previousTitle !== undefined && previousTitle !== change.title
        const parts = edited && before && after && before.text !== after.text
          ? diffClauseWording(before.text, after.text) : undefined
        return <details key={change.id} open>
          <summary>{change.title} <span>{change.kinds.map(kind => compareText(`kinds.${kind}`)).join(", ")}</span>
            {headingChanged && <span> · {comparisonText("headingChanged")}</span>}
          </summary>
          <div className="snapshot-text">
            {before && <div><h3>{compareText("clause", { number: before.number, revision: earlier?.revision ?? "" })}</h3>
              {headingChanged && <p className="compared-clause-heading"><del>{previousTitle}</del></p>}
              <p>{comparisonWording(before.text, parts, "earlier", checkText("emptyClause"))}</p></div>}
            {after && <div><h3>{compareText("clause", { number: after.number, revision: later.revision })}</h3>
              {headingChanged && <p className="compared-clause-heading"><ins>{change.title}</ins></p>}
              <p>{comparisonWording(after.text, parts, "later", checkText("emptyClause"))}</p></div>}
          </div>
          {rationale && <ComparisonRationale href={contractHref} clause={change.id} preview={rationale} />}
        </details>
      })}
    </section>}
  </NextIntlClientProvider></WorkspaceShell>
}
