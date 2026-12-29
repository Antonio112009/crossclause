// SPDX-License-Identifier: AGPL-3.0-only
import { randomUUID } from "node:crypto"
import Link from "next/link"
import { notFound } from "next/navigation"
import { NextIntlClientProvider, useFormatter, useTranslations } from "next-intl"
import { getMessages, getTranslations } from "next-intl/server"
import { ArrowLeft } from "lucide-react"
import { workspaceIdentity } from "@/app/_identity"
import { IdentityUnavailable } from "@/components/identity-shell"
import { WorkspaceShell } from "@/app/workspace/_shell"
import { clauseOutline } from "@/lib/clause-hierarchy"
import { discussionReplyAnchor } from "@/lib/clause-notes"
import { contractLink, contractRevisionNumber } from "@/lib/contract-links"
import { isClauseId, readClauseNoteSelection, targetTitle, type OrderedDraft } from "@/lib/contract"
import { draftingQuestionCopy, contractDraftingQuestions, draftingQuestions } from "@/lib/drafting-questions"
import { listClauseReactions, type ClauseReaction } from "@/server/clause-reactions"
import { listContractNotes, listDiscussionColleagues, type ClauseDiscussion, type DiscussionColleague } from "@/server/contract-notes"
import { readContract } from "@/server/contracts"
import { readOrganisation, validUuid } from "@/server/organisations"
import { readProject } from "@/server/projects"
import { addClauseNote, writeClauseDiscussion, writeNoteReaction } from "../../../actions"
import { DiscussionForm } from "./discussion-form"
import { NoteForm } from "./note-form"
import { NoteReactions } from "./note-reactions"

function DiscussionTime({ date }: { date: Date }) {
  const format = useFormatter()
  return <time dateTime={date.toISOString()}>{format.dateTime(date, { dateStyle: "medium", timeStyle: "short" })} UTC</time>
}

function Notes({ notes, reactions, draft, href, scope, writable, colleagues, viewer, removed = false }: {
  notes: ClauseDiscussion[]
  reactions: Map<string, ClauseReaction[]>
  draft: OrderedDraft
  href: string
  scope: { organisationId: string; projectId: string; contractId: string }
  writable: boolean
  colleagues: DiscussionColleague[]
  viewer: DiscussionColleague
  removed?: boolean
}) {
  const t = useTranslations("clauseNotes")
  const reasons = useTranslations("editorInspector.noteReasons")
  return <ul className="clause-note-list">
    {notes.map(note => {
      const lastState = note.activity.findLast(activity => activity.kind === "resolve" || activity.kind === "reopen")
      const assignee = note.activity.findLast(activity => activity.kind === "assign" || activity.kind === "unassign")?.assignee ?? null
      const resolved = lastState?.kind === "resolve"
      const action = writeClauseDiscussion.bind(null, scope.organisationId, scope.projectId, scope.contractId, note.id)
      const replyId = randomUUID()
      return <li key={note.id} id={`note-${note.id}`} className="clause-note">
        <div className="clause-note-heading">
          <h3>{removed ? t("removedClause") : targetTitle(note.clause, draft.clauses)}</h3>
          <span>{reasons(note.reason)} · {t(resolved ? "resolved" : "open")}</span>
        </div>
        {assignee && <p className="discussion-author">{t("assigned", { name: assignee.name })}</p>}
        {note.selection && <blockquote aria-label={t("savedWording")} className="clause-note-body">{note.selection.quote}</blockquote>}
        <p className="clause-note-body">{note.body}</p>
        <footer>
          <span>{note.author} · <DiscussionTime date={note.createdAt} /></span>
          {!removed && <Link href={contractLink(href, { clause: note.clause })}>{t("currentClause")}</Link>}
          <Link href={contractLink(href, { revision: note.revision, clause: note.clause, note: note.selection ? note.id : undefined })}>{t("originalRevision", { revision: note.revision })}</Link>
        </footer>
        {note.activity.length > 0 && <ol className="discussion-history" aria-label={t("history")}>
          {note.activity.map(event => <li key={event.id}
            id={event.kind === "reply" ? discussionReplyAnchor(note.id, event.id) : undefined}
            tabIndex={event.kind === "reply" ? -1 : undefined}>
            <p className="discussion-author">{event.author} · <DiscussionTime date={new Date(event.createdAt)} /></p>
            {event.mention && <p className="discussion-author">{t("mentioned", { name: event.mention })}</p>}
            <p className="clause-note-body">{event.body ?? (event.kind === "reply" ? ""
              : t(`events.${event.kind}`, { name: event.assignee?.name ?? "" }))}</p>
          </li>)}
        </ol>}
        <NoteReactions reactions={reactions.get(note.id) ?? []}
          action={writable ? writeNoteReaction.bind(null, scope.organisationId, scope.projectId, scope.contractId, note.id) : undefined} />
        {writable && <DiscussionForm key={replyId} noteId={note.id} resolved={resolved} colleagues={colleagues} reply={action.bind(null, replyId, "reply")}
          changeState={action.bind(null, randomUUID(), resolved ? "reopen" : "resolve")}
          assignee={assignee} assignable={[viewer, ...colleagues]} assign={action.bind(null, randomUUID(), "assign")} />}
      </li>
    })}
  </ul>
}

export default async function ContractNotesPage({ params, searchParams }: {
  params: Promise<{ organisationId: string; projectId: string; contractId: string }>
  searchParams: Promise<{
    clause?: string | string[]; from?: string | string[]; to?: string | string[]; revision?: string | string[]; question?: string | string[]
  }>
}) {
  const { organisationId, projectId, contractId } = await params
  const identity = await workspaceIdentity(organisationId)
  if (!identity) return <IdentityUnavailable />
  if (![organisationId, projectId, contractId].every(validUuid)) notFound()
  const pool = identity.runtime.applicationPool
  const scope = { organisationId, projectId, contractId, actorId: identity.actor.id }
  const context = await Promise.all([readContract(pool, scope), readOrganisation(pool, scope),
    listContractNotes(pool, scope), readProject(pool, scope, projectId), listClauseReactions(pool, scope), listDiscussionColleagues(pool, scope)])
    .catch(() => undefined)
  if (!context) return <IdentityUnavailable />
  const [contract, organisation, notes, project, reactions, colleagues] = context
  const byNote = Map.groupBy(reactions, reaction => reaction.noteId)
  if (!contract || !organisation || !project || organisation.role === "reader") notFound()
  const writable = !project.archivedAt
  const viewer = { id: identity.actor.id, name: identity.actor.name }
  const { draft, revision, title } = contract
  const requested = await searchParams
  const rangeRequested = requested.from !== undefined || requested.to !== undefined || requested.revision !== undefined
  const selected = isClauseId(requested.clause) && draft.order.includes(requested.clause) ? requested.clause : undefined
  const followUpRequested = requested.question !== undefined
  const followUp = typeof requested.question === "string" && contract.canEdit && selected && !rangeRequested
    ? draftingQuestions(contractDraftingQuestions(
      contract.starterId, contract.starterVersion, contract.draftingBrief, { deepReview: true },
    ), draft, selected).find(question => question.id === requested.question && question.target === selected)
    : undefined
  const [t, catalogue, { clauseNotes, editorInspector: { noteReasons } }] = await Promise.all([
    getTranslations("clauseNotes"), getTranslations("questionCatalogue"), getMessages(),
  ])
  const questionText = followUpRequested ? await getTranslations("draftingDecisions") : undefined
  const followUpMessage = followUpRequested && !followUp ? questionText?.("followUpUnavailable") : undefined
  let anchor = null
  let anchorLabel: string | undefined
  if (rangeRequested) {
    const sourceRevision = contractRevisionNumber(requested.revision)
    const from = contractRevisionNumber(requested.from)
    const to = contractRevisionNumber(requested.to)
    if (!writable || !isClauseId(requested.clause) || !sourceRevision || !from || !to) notFound()
    const source = sourceRevision === revision ? contract : await readContract(pool, scope, sourceRevision).catch(() => undefined)
    if (source === undefined) return <IdentityUnavailable />
    if (!source) notFound()
    const selection = readClauseNoteSelection(source.draft, requested.clause, { from, to })
    if (!selection) notFound()
    anchor = { clause: requested.clause, revision: sourceRevision, range: { from, to }, quote: selection.quote }
    anchorLabel = t("wordingSource", { heading: targetTitle(anchor.clause, source.draft.clauses), revision: sourceRevision })
  }
  const href = `/workspace/${organisationId}/projects/${projectId}/contracts/${contractId}`
  const current = new Set(draft.order)
  const attached = notes.filter(note => current.has(note.clause))
  const removed = notes.filter(note => !current.has(note.clause))
  const requestId = randomUUID()

  return <WorkspaceShell organisationId={organisationId} projectId={projectId}><NextIntlClientProvider messages={{ clauseNotes, editorInspector: { noteReasons } }}>
    <Link href={contractLink(href, { clause: selected })} className="workspace-back">
      <ArrowLeft size={16} aria-hidden="true" /> {t("back")}
    </Link>
    <header className="workspace-intro"><h1>{t("title")}</h1><p>{title}</p></header>
    {followUpMessage && <p role="status">{followUpMessage}</p>}
    {writable && (!followUpRequested || followUp) && <NoteForm key={requestId}
      action={addClauseNote.bind(null, organisationId, projectId, contractId, requestId, anchor?.revision ?? revision,
        anchor && { clause: anchor.clause, range: anchor.range })}
      clauses={anchor ? [{ id: anchor.clause, label: anchorLabel ?? "" }] :
        [...clauseOutline(draft).values()].flatMap(({ id, number }) => !followUp || id === followUp.target ? [{ id, label: `${number}. ${targetTitle(id, draft.clauses)}` }] : [])}
      selected={anchor?.clause ?? selected} wording={anchor?.quote} followUp={followUp && questionText ? draftingQuestionCopy(followUp, "text", questionText, catalogue) : undefined}
    />}
    <section className="workspace-projects" aria-labelledby="clause-notes-title">
      <h2 id="clause-notes-title">{t("currentClauses")}</h2>
      {attached.length ? <Notes notes={attached} reactions={byNote} draft={draft} href={href} scope={scope} writable={writable} colleagues={colleagues} viewer={viewer} /> : <p className="projects-empty">{t("empty")}</p>}
    </section>
    {removed.length > 0 && <section className="workspace-projects" aria-labelledby="removed-notes-title">
      <h2 id="removed-notes-title">{t("removedClauses")}</h2>
      <Notes notes={removed} reactions={byNote} draft={draft} href={href} scope={scope} writable={writable} colleagues={colleagues} viewer={viewer} removed />
    </section>}
  </NextIntlClientProvider></WorkspaceShell>
}
