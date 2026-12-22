// SPDX-License-Identifier: AGPL-3.0-only
import { randomUUID } from "node:crypto"
import { ArrowLeft } from "lucide-react"
import Link from "next/link"
import { notFound } from "next/navigation"
import { NextIntlClientProvider } from "next-intl"
import { getMessages, getTranslations } from "next-intl/server"
import { workspaceIdentity } from "@/app/_identity"
import { SignOutButton } from "@/components/identity-forms"
import { IdentityShell, IdentityUnavailable } from "@/components/identity-shell"
import { DraftCreationForm } from "@/components/draft-creation-form"
import { contractRevisionNumber } from "@/lib/contract-links"
import { findStarterTemplate, findStarterVersion, starterJurisdiction, starterTemplates } from "@/lib/starter-templates"
import { contractTitleLimit } from "@/server/contracts"
import { readOrganisation, validUuid } from "@/server/organisations"
import { readProject } from "@/server/projects"
import { addStarterContract } from "../actions"

export default async function ProjectTemplatesPage({ params, searchParams }: {
  params: Promise<{ organisationId: string; projectId: string }>
  searchParams: Promise<{ template?: string | string[]; version?: string | string[] }>
}) {
  const { organisationId, projectId } = await params
  const identity = await workspaceIdentity(organisationId)
  if (!identity) return <IdentityUnavailable />
  if (!validUuid(organisationId) || !validUuid(projectId)) notFound()
  const pool = identity.runtime.applicationPool
  const scope = { organisationId, actorId: identity.actor.id }
  const access = await Promise.all([readProject(pool, scope, projectId), readOrganisation(pool, scope)])
    .catch(() => undefined)
  if (!access) return <IdentityUnavailable />
  const [project, organisation] = access
  if (!project || project.archivedAt || (organisation?.role !== "owner" && organisation?.role !== "editor")) notFound()

  const { template: requested, version } = await searchParams
  const selected = version === undefined
    ? (requested === undefined ? starterTemplates[0] : findStarterTemplate(requested))
    : findStarterVersion(typeof requested === "string" ? requested : null, contractRevisionNumber(version))
  if (!selected) notFound()
  const [t, { governingLawFields, project: projectMessages }] = await Promise.all([getTranslations("projectTemplates"), getMessages()])
  const projectHref = `/workspace/${organisationId}/projects/${projectId}`

  return <IdentityShell wide actions={<SignOutButton />}>
    <Link href={projectHref} className="workspace-back">
      <ArrowLeft size={16} aria-hidden="true" /> {project.name}
    </Link>
    <header className="workspace-intro project-heading"><h1>{t("starters")}</h1>
      <Link href={projectHref + "/templates/project"} className="stored-project-link">{t("title")}</Link>
    </header>
    <div className="template-library">
      <nav aria-label={t("starterList")}>
        <ul className="template-list">
          {starterTemplates.map(template => <li key={template.id}>
            <Link href={`${projectHref}/templates?template=${template.id}`} aria-current={template.id === selected.id ? "page" : undefined}>
              {template.title}
            </Link>
          </li>)}
        </ul>
      </nav>
      <section className="template-preview" aria-labelledby="selected-template">
        <header>
          <h2 id="selected-template">{selected.title}</h2>
          <p>{selected.purpose}</p>
        </header>
        <dl className="template-facts">
          <div><dt>{t("parties")}</dt><dd>{selected.parties}</dd></div>
          <div><dt>{t("jurisdiction")}</dt><dd>{starterJurisdiction.name}</dd></div>
          <div><dt>{t("version")}</dt><dd>{selected.version}</dd></div>
          <div><dt>{t("reviewStatus")}</dt><dd>{t("unreviewed")}</dd></div>
        </dl>
        <p>{selected.assumption}</p>
        <section aria-labelledby="template-outline">
          <h3 id="template-outline">{t("outline")}</h3>
          <ol>{selected.clauses.map(clause => <li key={clause}>{clause}</li>)}</ol>
        </section>
        <div className="template-preparation">
          <section aria-labelledby="template-inputs">
            <h3 id="template-inputs">{t("requiredInputs")}</h3>
            <ul>{selected.inputs.map(input => <li key={input}>{input}</li>)}</ul>
          </section>
          <section aria-labelledby="template-questions">
            <h3 id="template-questions">{t("questions")}</h3>
            <ul>{selected.questions.map(question => <li key={question.id}>{question.text}</li>)}</ul>
          </section>
        </div>
        <NextIntlClientProvider messages={{ governingLawFields, project: projectMessages }}>
          <DraftCreationForm key={selected.id} createLabel={t("createFromStarter")} nameLimit={contractTitleLimit} starterLaw={starterJurisdiction}
            action={addStarterContract.bind(null, organisationId, projectId, randomUUID(), selected.id, selected.version)} />
        </NextIntlClientProvider>
      </section>
    </div>
  </IdentityShell>
}
