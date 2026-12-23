// SPDX-License-Identifier: AGPL-3.0-only
import { randomUUID } from "node:crypto"
import Link from "next/link"
import { notFound } from "next/navigation"
import { getTranslations } from "next-intl/server"
import { ArrowRight, Folder } from "lucide-react"
import { IdentityUnavailable } from "@/components/identity-shell"
import { WorkspaceShell } from "@/app/workspace/_shell"
import { NameForm } from "@/components/name-form"
import { ResumeContractTab } from "@/components/contract-tabs"
import { contractTabStorageKey } from "@/lib/contract-tabs"
import { buttonVariants } from "@/components/ui/button"
import { workspaceIdentity } from "@/app/_identity"
import { canReadCompanyBankDetails } from "@/server/company-bank-details"
import { openOwnershipTransfer } from "@/server/organisation-ownership"
import { readOrganisation, validUuid } from "@/server/organisations"
import { listProjects, projectNameLimit } from "@/server/projects"
import { readOrganisationIsolation } from "@/server/organisation-isolation"
import { recentOrganisationActivity } from "@/server/organisation-activity"
import { addProject, saveOrganisationIsolation } from "./actions"
import { IsolationForm } from "./isolation-form"
import { RecentActivity } from "./recent-activity"

function ProjectLinks({ organisationId, projects }: { organisationId: string; projects: { id: string; name: string }[] }) {
  return <ul className="organisation-list">
    {projects.map(project => <li key={project.id}>
      <Link href={`/workspace/${organisationId}/projects/${project.id}`} className="organisation-link">
        <span className="file-icon" aria-hidden="true"><Folder size={20} /></span>
        <span className="organisation-title"><strong>{project.name}</strong></span>
        <ArrowRight size={18} aria-hidden="true" />
      </Link>
    </li>)}
  </ul>
}

export default async function OrganisationPage({ params }: { params: Promise<{ organisationId: string }> }) {
  const { organisationId } = await params
  const identity = await workspaceIdentity(organisationId)
  if (!identity) return <IdentityUnavailable />
  if (!validUuid(organisationId)) notFound()

  const [t, home, deletionHistory, ownership] = await Promise.all([
    getTranslations("organisation"), getTranslations("home"),
    getTranslations("deletionHistory"), getTranslations("organisationOwnership"),
  ])
  const pool = identity.runtime.applicationPool
  const scope = { actorId: identity.actor.id, organisationId }
  const organisation = await readOrganisation(pool, scope).catch(() => undefined)
  if (organisation === undefined) return <IdentityUnavailable />
  if (!organisation) notFound()
  const content = await Promise.all([
    listProjects(pool, scope),
    listProjects(pool, scope, true),
    organisation.role === "owner" ? readOrganisationIsolation(pool, scope) : null,
    recentOrganisationActivity(pool, scope).catch(() => null),
    organisation.role !== "owner" ? openOwnershipTransfer(pool, scope).catch(() => null) : null,
    organisation.role !== "owner" ? canReadCompanyBankDetails(pool, scope).catch(() => false) : false,
  ]).catch(() => null)
  if (!content) return <IdentityUnavailable />
  const [projects, archivedProjects, isolation, activity, ownershipOffer, showBankDetails] = content

  return <WorkspaceShell organisationId={organisationId}>
    <header className="workspace-intro project-heading">
      <h1>{organisation.name}</h1>
      {showBankDetails && <Link className={buttonVariants({ variant: "outline" })}
        href={`/workspace/${organisationId}/bank-details`} prefetch={false}>{t("bankDetails")}</Link>}
    </header>
    {ownershipOffer && <p role="status" className="mb-4">
      <Link href={`/workspace/${organisationId}/ownership`} className="stored-project-link" prefetch={false}>
        {ownership("reviewOffer")}
      </Link>
    </p>}
    <dl className="organisation-facts">
      <div><dt>{t("role")}</dt><dd className="role-label">{home(`roles.${organisation.role}`)}</dd></div>
      <div><dt>{t("isolation")}</dt><dd>{t((isolation?.isolated ?? organisation.isolated) ? "on" : "off")}</dd></div>
    </dl>
    <ResumeContractTab organisationId={organisationId.toLowerCase()} storageKey={contractTabStorageKey(scope.actorId, organisationId)} />
    {isolation && <div>
      <IsolationForm key={isolation.version} isolated={isolation.isolated} label={t("keepIsolated")}
        description={t("isolationHelp")} save={t("saveIsolation")} saving={t("saving")}
        action={saveOrganisationIsolation.bind(null, organisationId, isolation.version)} />
      <Link href={`/workspace/${organisationId}/security#isolation-history`} className="stored-project-link" prefetch={false}>
        {t("isolationHistory")}
      </Link>
    </div>}
    <section className="workspace-projects" aria-labelledby="projects-title">
      <h2 id="projects-title">{t("projects")}</h2>
      {organisation.role === "owner" && <NameForm action={addProject.bind(null, organisationId, randomUUID())}
        label={t("projectName")} createLabel={t("createProject")} pendingLabel={home("creating")} nameLimit={projectNameLimit} />}
      {projects.length ? <ProjectLinks organisationId={organisationId} projects={projects} />
        : <p className="projects-empty">{t("noProjects")}</p>}
      {organisation.role === "owner" && <Link href={`/workspace/${organisationId}/project-deletions`}
        className="text-sm font-medium text-primary underline underline-offset-2" prefetch={false}>{deletionHistory("projectTitle")}</Link>}
    </section>
    {archivedProjects.length > 0 && <details className="workspace-projects">
      <summary>{t("archives")}</summary>
      <ProjectLinks organisationId={organisationId} projects={archivedProjects} />
    </details>}
    <RecentActivity organisationId={organisationId} activity={activity} />
  </WorkspaceShell>
}
