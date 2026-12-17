// SPDX-License-Identifier: AGPL-3.0-only
import { randomUUID } from "node:crypto"
import Link from "next/link"
import { notFound } from "next/navigation"
import { ArrowLeft } from "lucide-react"
import { workspaceIdentity } from "@/app/_identity"
import { IdentityShell, IdentityUnavailable } from "@/components/identity-shell"
import { SignOutButton } from "@/components/identity-forms"
import { noteReasons } from "@/lib/clause-notes"
import { contractLink } from "@/lib/contract-links"
import { isClauseId, targetTitle, type OrderedDraft } from "@/lib/contract"
import { listClauseReactions, type ClauseReaction } from "@/server/clause-reactions"
import { listContractNotes, listDiscussionColleagues, type ClauseDiscussion, type DiscussionColleague } from "@/server/contract-notes"
import { readContract } from "@/server/contracts"
import { readOrganisation, validUuid } from "@/server/organisations"
import { readProject } from "@/server/projects"
import { addClauseNote, writeClauseDiscussion, writeNoteReaction } from "../../../actions"
import { DiscussionForm } from "./discussion-form"
import { NoteForm } from "./note-form"
import { NoteReactions } from "./note-reactions"

const utcDate = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" })

function DiscussionTime({ date }: { date: Date }) {
  return <time dateTime={date.toISOString()}>{utcDate.format(date)} UTC</time>
}

function Notes({ notes, reactions, draft, href, scope, writable, colleagues, removed = false }: {
  notes: ClauseDiscussion[]
  reactions: Map<string, ClauseReaction[]>
  draft: OrderedDraft
  href: string
  scope: { organisationId: string; projectId: string; contractId: string }
  writable: boolean
  colleagues: DiscussionColleague[]
  removed?: boolean
}) {
  return <ul className="clause-note-list">
    {notes.map(note => {
      const lastState = note.activity.findLast(activity => activity.kind !== "reply")
      const resolved = lastState?.kind === "resolve"
      const action = writeClauseDiscussion.bind(null, scope.organisationId, scope.projectId, scope.contractId, note.id)
      const replyId = randomUUID()
      return <li key={note.id} id={`note-${note.id}`} className="clause-note">
        <div className="clause-note-heading">
          <h3>{removed ? "Removed clause" : targetTitle(note.clause, draft.clauses)}</h3>
          <span>{noteReasons[note.reason]} · {resolved ? "Resolved" : "Open"}</span>
        </div>
        <p className="clause-note-body">{note.body}</p>
        <footer>
          <span>{note.author} · <DiscussionTime date={note.createdAt} /></span>
          {!removed && <Link href={contractLink(href, { clause: note.clause })}>Current clause</Link>}
          <Link href={contractLink(href, { revision: note.revision, clause: note.clause })}>Original revision {note.revision}</Link>
        </footer>
        {note.activity.length > 0 && <ol className="discussion-history" aria-label="Discussion history">
          {note.activity.map(event => <li key={event.id}>
            <p className="discussion-author">{event.author} · <DiscussionTime date={new Date(event.createdAt)} /></p>
            {event.mention && <p className="discussion-author">Mentioned @{event.mention}</p>}
            <p className="clause-note-body">{event.kind === "reply" ? event.body :
              event.kind === "resolve" ? "Resolved the discussion." : "Reopened the discussion."}</p>
          </li>)}
        </ol>}
        <NoteReactions reactions={reactions.get(note.id) ?? []}
          action={writable ? writeNoteReaction.bind(null, scope.organisationId, scope.projectId, scope.contractId, note.id) : undefined} />
        {writable && <DiscussionForm key={replyId} noteId={note.id} resolved={resolved} colleagues={colleagues} reply={action.bind(null, replyId, "reply")}
          changeState={action.bind(null, randomUUID(), resolved ? "reopen" : "resolve")} />}
      </li>
    })}
  </ul>
}

export default async function ContractNotesPage({ params, searchParams }: {
  params: Promise<{ organisationId: string; projectId: string; contractId: string }>
  searchParams: Promise<{ clause?: string | string[] }>
}) {
  const identity = await workspaceIdentity()
  if (!identity) return <IdentityUnavailable />
  const { organisationId, projectId, contractId } = await params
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
  const { draft, revision, title } = contract
  const requested = (await searchParams).clause
  const selected = isClauseId(requested) && draft.order.includes(requested) ? requested : undefined
  const href = `/workspace/${organisationId}/projects/${projectId}/contracts/${contractId}`
  const current = new Set(draft.order)
  const attached = notes.filter(note => current.has(note.clause))
  const removed = notes.filter(note => !current.has(note.clause))
  const requestId = randomUUID()

  return <IdentityShell wide actions={<SignOutButton />}>
    <Link href={contractLink(href, { clause: selected })} className="workspace-back">
      <ArrowLeft size={16} aria-hidden="true" /> Back to contract
    </Link>
    <header className="workspace-intro"><h1>Internal notes</h1><p>{title}</p></header>
    {writable && <NoteForm key={requestId}
      action={addClauseNote.bind(null, organisationId, projectId, contractId, requestId, revision)}
      clauses={draft.order.map((id, index) => ({ id, label: `${index + 1}. ${targetTitle(id, draft.clauses)}` }))}
      selected={selected}
    />}
    <section className="workspace-projects" aria-labelledby="clause-notes-title">
      <h2 id="clause-notes-title">Current clauses</h2>
      {attached.length ? <Notes notes={attached} reactions={byNote} draft={draft} href={href} scope={scope} writable={writable} colleagues={colleagues} /> : <p className="projects-empty">No notes on current clauses.</p>}
    </section>
    {removed.length > 0 && <section className="workspace-projects" aria-labelledby="removed-notes-title">
      <h2 id="removed-notes-title">Removed clauses</h2>
      <Notes notes={removed} reactions={byNote} draft={draft} href={href} scope={scope} writable={writable} colleagues={colleagues} removed />
    </section>}
  </IdentityShell>
}
