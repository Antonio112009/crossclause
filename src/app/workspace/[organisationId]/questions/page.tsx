// SPDX-License-Identifier: AGPL-3.0-only
import { draftingQuestionCopy } from "@/lib/drafting-questions"
import Link from "next/link"
import { notFound } from "next/navigation"
import { getTranslations } from "next-intl/server"
import { ArrowLeft } from "lucide-react"
import { workspaceIdentity } from "@/app/_identity"
import { SignOutButton } from "@/components/identity-forms"
import { IdentityShell, IdentityUnavailable } from "@/components/identity-shell"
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
  const [drafts, flags, questionText, t, reasons, catalogue] = await Promise.all([
    organisation.role === "reviewer" ? null : openOrganisationDraftingQuestions(pool, scope).catch(() => undefined),
    listOpenClauseFlags(pool, scope).catch(() => undefined),
    getTranslations("draftingDecisions"), getTranslations("organisationQuestions"), getTranslations("editorInspector.noteReasons"),
    getTranslations("questionCatalogue"),
  ])
  const byContract = Map.groupBy(flags ?? [], flag => `${flag.projectId}/${flag.contractId}`)

  return <IdentityShell wide actions={<SignOutButton />}>
    <Link href={href} className="workspace-back"><ArrowLeft size={16} aria-hidden="true" /> {t("back", { organisation: organisation.name })}</Link>
    <header className="workspace-intro"><h1>{t("title")}</h1><p>{organisation.name}</p></header>
    {drafts !== null && <section aria-label={t("questions")}>
      {drafts === undefined ? <p role="status">{t("questionsUnavailable")}</p> : drafts.length ?
        <ul className="organisation-list drafting-question-directory">
          {drafts.map(draft => <li key={`${draft.projectId}/${draft.contractId}`} className="version-row">
            <div className="organisation-title">
              <h2><Link className="stored-project-link" href={`${href}/projects/${draft.projectId}/contracts/${draft.contractId}`}>
                {draft.title}
              </Link></h2>
              <p>{draft.project}</p>
              <ul>{draft.questions.map(question => <li key={question.id}>
                {draftingQuestionCopy(question, "text", questionText, catalogue)}{question.needsReview && <span> · {questionText("needsReview")}</span>}
              </li>)}</ul>
            </div>
          </li>)}
        </ul> : <p className="projects-empty">{t("noQuestions")}</p>}
    </section>}
    <section className="workspace-projects" aria-labelledby="open-clause-flags">
      <h2 id="open-clause-flags">{t("flags")}</h2>
      {flags === undefined ? <p role="status">{t("flagsUnavailable")}</p> : byContract.size > 0 ?
        <ul className="organisation-list drafting-question-directory">
          {[...byContract].map(([key, [first, ...others]]) => <li key={key} className="version-row">
            <div className="organisation-title">
              <h3>{first.title}</h3>
              <p>{first.project}</p>
              <ul>{[first, ...others].map(flag => <li key={flag.id}>
                <Link className="stored-project-link" href={`${href}/projects/${flag.projectId}/contracts/${flag.contractId}/notes#note-${flag.id}`}>
                  {reasons(flag.reason)}{flag.orphaned && " · " + t("removedClause")} · {flag.author}
                </Link>
                {flag.assignee && <p>{t("assigned", { name: flag.assignee })}</p>}
                <p className="clause-note-body">{flag.excerpt}{flag.truncated && "…"}</p>
              </li>)}</ul>
            </div>
          </li>)}
        </ul> : <p className="projects-empty">{t("noFlags")}</p>}
    </section>
  </IdentityShell>
}
