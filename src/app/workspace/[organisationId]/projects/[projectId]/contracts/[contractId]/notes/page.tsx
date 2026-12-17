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
import { listContractNotes, type ClauseNote } from "@/server/contract-notes"
import { readContract } from "@/server/contracts"
import { readOrganisation, validUuid } from "@/server/organisations"
import { addClauseNote } from "../../../actions"
import { NoteForm } from "./note-form"

const utcDate = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" })

function Notes({ notes, draft, href, removed = false }: {
  notes: ClauseNote[]
  draft: OrderedDraft
  href: string
  removed?: boolean
}) {
  return <ul className="clause-note-list">
    {notes.map(note => <li key={note.id} id={`note-${note.id}`} className="clause-note">
      <div className="clause-note-heading">
        <h3>{removed ? "Removed clause" : targetTitle(note.clause, draft.clauses)}</h3>
        <span>{noteReasons[note.reason]}</span>
      </div>
      <p className="clause-note-body">{note.body}</p>
      <footer>
        <span>{note.author} · <time dateTime={note.createdAt.toISOString()}>{utcDate.format(note.createdAt)} UTC</time></span>
        {!removed && <Link href={contractLink(href, { clause: note.clause })}>Current clause</Link>}
        <Link href={contractLink(href, { revision: note.revision, clause: note.clause })}>Original revision {note.revision}</Link>
      </footer>
    </li>)}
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
  const context = await Promise.all([readContract(pool, scope), readOrganisation(pool, scope), listContractNotes(pool, scope)])
    .catch(() => undefined)
  if (!context) return <IdentityUnavailable />
  const [contract, organisation, notes] = context
  if (!contract || !organisation || organisation.role === "reader") notFound()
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
    <NoteForm key={requestId}
      action={addClauseNote.bind(null, organisationId, projectId, contractId, requestId, revision)}
      clauses={draft.order.map((id, index) => ({ id, label: `${index + 1}. ${targetTitle(id, draft.clauses)}` }))}
      selected={selected}
    />
    <section className="workspace-projects" aria-labelledby="clause-notes-title">
      <h2 id="clause-notes-title">Current clauses</h2>
      {attached.length ? <Notes notes={attached} draft={draft} href={href} /> : <p className="projects-empty">No notes on current clauses.</p>}
    </section>
    {removed.length > 0 && <section className="workspace-projects" aria-labelledby="removed-notes-title">
      <h2 id="removed-notes-title">Removed clauses</h2>
      <Notes notes={removed} draft={draft} href={href} removed />
    </section>}
  </IdentityShell>
}
