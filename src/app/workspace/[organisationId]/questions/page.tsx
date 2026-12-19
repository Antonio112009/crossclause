// SPDX-License-Identifier: AGPL-3.0-only
import { MessageCircleQuestion as PageIcon } from "lucide-react"
import Link from "next/link"
import { notFound } from "next/navigation"
import { getTranslations } from "next-intl/server"
import { ArrowLeft } from "lucide-react"
import { workspaceIdentity } from "@/app/_identity"
import { SignOutButton } from "@/components/identity-forms"
import { IdentityShell, IdentityUnavailable } from "@/components/identity-shell"
import { noteReasons } from "@/lib/clause-notes"
import { listOpenClauseFlags } from "@/server/open-clause-flags"
import { openOrganisationDraftingQuestions } from "@/server/open-drafting-questions"
import { readOrganisation, validUuid } from "@/server/organisations"

export default async function OrganisationQuestionsPage({ params }: { params: Promise<{ organisationId: string }> }) {
  const { organisationId } = await params
  if (!validUuid(organisationId)) notFound()
  const href = `/workspace/${organisationId}`
  const identity = await workspaceIdentity(organisationId, href + "/questions")
  if (!identity) return <IdentityUnavailable />
  const pool = identity.runtime.applicationPool
  const scope = { organisationId, actorId: identity.actor.id }
  const organisation = await readOrganisation(pool, scope).catch(() => undefined)
  if (organisation === undefined) return <IdentityUnavailable />
  if (!organisation || organisation.role === "reader") notFound()
  const [drafts, flags, questionText] = await Promise.all([
    organisation.role === "reviewer" ? null : openOrganisationDraftingQuestions(pool, scope).catch(() => undefined),
    listOpenClauseFlags(pool, scope).catch(() => undefined),
    getTranslations("draftingDecisions"),
  ])
  const byContract = Map.groupBy(flags ?? [], flag => `${flag.projectId}/${flag.contractId}`)

  return <IdentityShell wide actions={<SignOutButton />}>
    <Link href={href} className="workspace-back"><ArrowLeft size={16} aria-hidden="true" /> Back to {organisation.name}</Link>
    <header className="workspace-intro"><h1><PageIcon aria-hidden="true" className="page-icon" />Open drafting questions</h1><p>{organisation.name}</p></header>
    {drafts !== null && <section aria-label="Drafting questions">
      {drafts === undefined ? <p role="status">Open drafting questions are unavailable.</p> : drafts.length ?
        <ul className="organisation-list drafting-question-directory">
          {drafts.map(draft => <li key={`${draft.projectId}/${draft.contractId}`} className="version-row">
            <div className="organisation-title">
              <h2><Link className="stored-project-link" href={`${href}/projects/${draft.projectId}/contracts/${draft.contractId}`}>
                {draft.title}
              </Link></h2>
              <p>{draft.project}</p>
              <ul>{draft.questions.map(question => <li key={question.id}>
                {question.text}{question.needsReview && <span> · {questionText("needsReview")}</span>}
              </li>)}</ul>
            </div>
          </li>)}
        </ul> : <p className="projects-empty">No open drafting questions in your editable drafts.</p>}
    </section>}
    <section className="workspace-projects" aria-labelledby="open-clause-flags">
      <h2 id="open-clause-flags">Open clause flags</h2>
      {flags === undefined ? <p role="status">Open clause flags are unavailable.</p> : byContract.size > 0 ?
        <ul className="organisation-list drafting-question-directory">
          {[...byContract].map(([key, [first, ...others]]) => <li key={key} className="version-row">
            <div className="organisation-title">
              <h3>{first.title}</h3>
              <p>{first.project}</p>
              <ul>{[first, ...others].map(flag => <li key={flag.id}>
                <Link className="stored-project-link" href={`${href}/projects/${flag.projectId}/contracts/${flag.contractId}/notes#note-${flag.id}`}>
                  {noteReasons[flag.reason]}{flag.orphaned ? " · Removed clause" : ""} · {flag.author}
                </Link>
                {flag.assignee && <p>Assigned to {flag.assignee}</p>}
                <p className="clause-note-body">{flag.excerpt}{flag.truncated && "…"}</p>
              </li>)}</ul>
            </div>
          </li>)}
        </ul> : <p className="projects-empty">No open flags in your visible active projects.</p>}
    </section>
  </IdentityShell>
}
