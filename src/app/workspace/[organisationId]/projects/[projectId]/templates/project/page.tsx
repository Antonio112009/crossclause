// SPDX-License-Identifier: AGPL-3.0-only
import { randomUUID } from "node:crypto"
import { ArrowLeft } from "lucide-react"
import Link from "next/link"
import { notFound } from "next/navigation"
import { workspaceIdentity } from "@/app/_identity"
import { DraftCreationForm } from "@/components/draft-creation-form"
import { SignOutButton } from "@/components/identity-forms"
import { IdentityShell, IdentityUnavailable } from "@/components/identity-shell"
import { contractTitleLimit } from "@/server/contracts"
import { readOrganisation, validUuid } from "@/server/organisations"
import { readProject } from "@/server/projects"
import { listProjectTemplates } from "@/server/project-templates"
import { addProjectTemplateContract, saveProjectTemplate } from "../../actions"
import { TemplateOutlineForm } from "./form"

export default async function ProjectOutlineLibrary({ params, searchParams }: {
  params: Promise<{ organisationId: string; projectId: string }>
  searchParams: Promise<{ template?: string | string[] }>
}) {
  const { organisationId, projectId } = await params
  const requested = (await searchParams).template
  if (![organisationId, projectId].every(validUuid) ||
    (requested !== undefined && (typeof requested !== "string" || !validUuid(requested)))) notFound()
  const identity = await workspaceIdentity()
  if (!identity) return <IdentityUnavailable />

  const pool = identity.runtime.applicationPool
  const scope = { organisationId, projectId, actorId: identity.actor.id }
  const access = await Promise.all([readProject(pool, scope, projectId), readOrganisation(pool, scope)]).catch(() => undefined)
  if (!access) return <IdentityUnavailable />
  const [project, organisation] = access
  if (!project || project.archivedAt || (organisation?.role !== "owner" && organisation?.role !== "editor")) notFound()
  const templates = await listProjectTemplates(pool, scope).catch(() => undefined)
  if (!templates) return <IdentityUnavailable />
  const selected = requested === undefined ? templates[0] : templates.find(item => item.id === requested.toLowerCase())
  if (requested !== undefined && !selected) notFound()

  const projectHref = `/workspace/${organisationId}/projects/${projectId}`
  const library = projectHref + "/templates/project"
  const formId = randomUUID()
  return <IdentityShell wide actions={<SignOutButton />}>
    <Link href={projectHref + "/templates"} className="workspace-back">
      <ArrowLeft size={16} aria-hidden="true" /> Starter templates
    </Link>
    <header className="workspace-intro"><h1>Project templates</h1><p>{project.name}</p></header>
    {selected ? <div className="template-library">
      <nav aria-label="Project template list">
        <ul className="template-list">{templates.map(template => <li key={template.id}>
          <Link href={library + "?template=" + template.id} aria-current={template.id === selected.id ? "page" : undefined}>
            {template.name}
          </Link>
        </li>)}</ul>
      </nav>
      <section className="template-preview" aria-labelledby="selected-project-template">
        <header><h2 id="selected-project-template">{selected.name}</h2><p>Version {selected.version}</p></header>
        {selected.purpose && <p>{selected.purpose}</p>}
        <section aria-labelledby="project-template-outline"><h3 id="project-template-outline">Clause outline</h3>
          <ol>{selected.headings.map((heading, index) => <li key={index}>{heading}</li>)}</ol>
        </section>
        <DraftCreationForm key={selected.id} createLabel="Create from this outline" nameLimit={contractTitleLimit}
          action={addProjectTemplateContract.bind(null, organisationId, projectId, randomUUID(), selected.id, selected.version)} />
      </section>
    </div> : <p className="projects-empty">No project templates yet.</p>}
    <details className="workspace-projects">
      <summary>Create a template outline</summary>
      <TemplateOutlineForm key={formId} action={saveProjectTemplate.bind(null, organisationId, projectId, formId)} />
    </details>
  </IdentityShell>
}
