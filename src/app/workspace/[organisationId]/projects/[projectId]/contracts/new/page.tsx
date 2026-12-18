// SPDX-License-Identifier: AGPL-3.0-only
import { randomUUID } from "node:crypto"
import { ArrowLeft, ArrowRight, Copy, FilePlus2, FileText, FileUp, LayoutTemplate, MessageSquare } from "lucide-react"
import Link from "next/link"
import { notFound } from "next/navigation"
import { workspaceIdentity } from "@/app/_identity"
import { DraftCreationForm } from "@/components/draft-creation-form"
import { IdentityShell, IdentityUnavailable } from "@/components/identity-shell"
import { SignOutButton } from "@/components/identity-forms"
import { projectSnapshotSources, recentProjectTemplates } from "@/server/contract-creation"
import { contractTitleLimit } from "@/server/contracts"
import { readOrganisation, validUuid } from "@/server/organisations"
import { readProject } from "@/server/projects"
import { addContract } from "../../actions"

function CreationMethods({ href, templatesHref }: { href: string; templatesHref: string }) {
  const methods = [
    { title: "Blank draft", example: "Write a new agreement with your own clause structure.", icon: FilePlus2, href: href + "?method=blank" },
    { title: "Starter template", example: "Use a starting outline for a statement of work.", icon: LayoutTemplate, href: templatesHref },
    { title: "Copy a snapshot", example: "Reuse a previous agreement for a new engagement.", icon: Copy, href: href + "?method=copy" },
    { title: "Import a document", example: "Bring an existing Word agreement into the editor.", icon: FileUp },
    { title: "Guided interview", example: "Answer questions about scope, payment and approval.", icon: MessageSquare },
  ]

  return <section className="workspace-projects" aria-labelledby="creation-methods-title">
    <h2 id="creation-methods-title">How would you like to start?</h2>
    <ul className="organisation-list">
      {methods.map(({ title, example, icon: Icon, href: methodHref }) => {
        const description = <>
          <span className="file-icon" aria-hidden="true"><Icon size={20} /></span>
          <span className="organisation-title"><strong>{title}</strong><span>{example}</span></span>
        </>
        return <li key={title}>{methodHref
          ? <Link className="organisation-link" href={methodHref}>{description}<ArrowRight size={18} aria-hidden="true" /></Link>
          : <div className="organisation-link creation-method-unavailable">{description}<span>Unavailable</span></div>}
        </li>
      })}
    </ul>
  </section>
}

export default async function NewContractPage({ params, searchParams }: {
  params: Promise<{ organisationId: string; projectId: string }>
  searchParams: Promise<{ method?: string | string[] }>
}) {
  const { organisationId, projectId } = await params
  const identity = await workspaceIdentity(organisationId)
  if (!identity) return <IdentityUnavailable />
  const { method } = await searchParams
  if (![organisationId, projectId].every(validUuid) ||
    (method !== undefined && method !== "blank" && method !== "copy")) notFound()

  const pool = identity.runtime.applicationPool
  const scope = { organisationId, projectId, actorId: identity.actor.id }
  const access = await Promise.all([readProject(pool, scope, projectId), readOrganisation(pool, scope)]).catch(() => undefined)
  if (!access) return <IdentityUnavailable />
  const [project, organisation] = access
  if (!project || project.archivedAt || (organisation?.role !== "owner" && organisation?.role !== "editor")) notFound()

  const projectHref = "/workspace/" + organisationId + "/projects/" + projectId
  const href = projectHref + "/contracts/new"
  const templatesHref = projectHref + "/templates"
  const recent = method === undefined ? await recentProjectTemplates(pool, scope).catch(() => undefined) : []
  const sources = method === "copy" ? await projectSnapshotSources(pool, scope).catch(() => undefined) : []
  if (!recent || !sources) return <IdentityUnavailable />

  return <IdentityShell wide actions={<SignOutButton />}>
    <Link href={method === undefined ? projectHref : href} className="workspace-back">
      <ArrowLeft size={16} aria-hidden="true" /> {method === undefined ? "Back to project" : "All creation methods"}
    </Link>
    <header className="workspace-intro">
      <h1>{method === "blank" ? "Blank draft" : method === "copy" ? "Copy a snapshot" : "New contract"}</h1>
      <p>{organisation.name} · {project.name}</p>
    </header>
    {method === undefined && <>
      <CreationMethods href={href} templatesHref={templatesHref} />
      {recent.length > 0 && <section className="workspace-projects" aria-labelledby="recent-templates-title">
        <h2 id="recent-templates-title">Recently used templates</h2>
        <ul className="organisation-list">
          {recent.map(({ kind, id, version, title }) => {
            const source = kind === "project"
              ? `${templatesHref}/project?${new URLSearchParams({ template: id, version: String(version) })}`
              : `${templatesHref}?${new URLSearchParams({ template: id })}`
            return <li key={`${kind}:${id}:${version}`}>
              <Link href={source} className="organisation-link">
                <span className="file-icon" aria-hidden="true"><LayoutTemplate size={20} /></span>
                <span className="organisation-title"><strong>{title}</strong><span>Version {version}</span></span>
                <ArrowRight size={18} aria-hidden="true" />
              </Link>
            </li>
          })}
        </ul>
      </section>}
    </>}
    {method === "blank" && <div className="contract-create-actions">
      <DraftCreationForm action={addContract.bind(null, organisationId, projectId, randomUUID())}
        createLabel="Create blank draft" nameLimit={contractTitleLimit} />
      <Link href={projectHref} className="workspace-back">Cancel</Link>
    </div>}
    {method === "copy" && <section className="workspace-projects" aria-labelledby="copy-source-title">
      <h2 id="copy-source-title">Choose a source contract</h2>
      {sources.length ? <ul className="organisation-list">
        {sources.map(contract => <li key={contract.id}>
          <Link className="organisation-link" href={projectHref + "/contracts/" + contract.id + "/versions#named-snapshots-title"}>
            <span className="file-icon" aria-hidden="true"><FileText size={20} /></span>
            <span className="organisation-title"><strong>{contract.title}</strong></span>
            <ArrowRight size={18} aria-hidden="true" />
          </Link>
        </li>)}
      </ul> : <p className="projects-empty">Name a snapshot in this project to use it as a source.</p>}
    </section>}
  </IdentityShell>
}
