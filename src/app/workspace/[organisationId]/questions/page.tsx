// SPDX-License-Identifier: AGPL-3.0-only
import Link from "next/link"
import { notFound } from "next/navigation"
import { ArrowLeft } from "lucide-react"
import { workspaceIdentity } from "@/app/_identity"
import { SignOutButton } from "@/components/identity-forms"
import { IdentityShell, IdentityUnavailable } from "@/components/identity-shell"
import { openOrganisationDraftingQuestions } from "@/server/open-drafting-questions"
import { readOrganisation, validUuid } from "@/server/organisations"

export default async function OrganisationQuestionsPage({ params }: { params: Promise<{ organisationId: string }> }) {
  const { organisationId } = await params
  if (!validUuid(organisationId)) notFound()
  const href = `/workspace/${organisationId}`
  const identity = await workspaceIdentity(href + "/questions")
  if (!identity) return <IdentityUnavailable />
  const pool = identity.runtime.applicationPool
  const scope = { organisationId, actorId: identity.actor.id }
  const [organisation, drafts] = await Promise.all([
    readOrganisation(pool, scope).catch(() => undefined),
    openOrganisationDraftingQuestions(pool, scope).catch(() => undefined),
  ])
  if (organisation === undefined) return <IdentityUnavailable />
  if (!organisation || drafts === null) notFound()

  return <IdentityShell wide actions={<SignOutButton />}>
    <Link href={href} className="workspace-back"><ArrowLeft size={16} aria-hidden="true" /> Back to {organisation.name}</Link>
    <header className="workspace-intro"><h1>Open drafting questions</h1><p>{organisation.name}</p></header>
    {drafts === undefined ? <p role="status">Open drafting questions are unavailable.</p> : drafts.length ?
      <ul className="organisation-list drafting-question-directory">
        {drafts.map(draft => <li key={`${draft.projectId}/${draft.contractId}`} className="version-row">
          <div className="organisation-title">
            <h2><Link className="stored-project-link" href={`${href}/projects/${draft.projectId}/contracts/${draft.contractId}`}>
              {draft.title}
            </Link></h2>
            <p>{draft.project}</p>
            <ul>{draft.questions.map(question => <li key={question.id}>{question.text}</li>)}</ul>
          </div>
        </li>)}
      </ul> : <p className="projects-empty">No open starter questions in your editable drafts.</p>}
  </IdentityShell>
}
