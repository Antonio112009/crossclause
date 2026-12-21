// SPDX-License-Identifier: AGPL-3.0-only
import Link from "next/link"
import { notFound } from "next/navigation"
import { NextIntlClientProvider } from "next-intl"
import { getLocale, getMessages, getTranslations } from "next-intl/server"
import { ArrowLeft } from "lucide-react"
import { workspaceIdentity } from "@/app/_identity"
import { IdentityShell, IdentityUnavailable } from "@/components/identity-shell"
import { RecheckOnRestore } from "@/components/recheck-on-restore"
import { SignOutButton } from "@/components/identity-forms"
import { starterTemplates } from "@/lib/starter-templates"
import { WorkspaceSearch } from "@/components/workspace-search"
import { listProjectClientFilters } from "@/server/clients"
import { readOrganisation, validUuid } from "@/server/organisations"
import { listProjects } from "@/server/projects"
import { searchOrganisation } from "./actions"

export default async function SearchPage({ params, searchParams }: {
  params: Promise<{ organisationId: string }>
  searchParams: Promise<{ project?: string | string[] }>
}) {
  const { organisationId } = await params
  if (!validUuid(organisationId)) notFound()
  const identity = await workspaceIdentity(organisationId)
  if (!identity) return <IdentityUnavailable />
  const scope = { organisationId, actorId: identity.actor.id }
  const pool = identity.runtime.applicationPool
  const workspace = await Promise.all([
    readOrganisation(pool, scope), listProjects(pool, scope), listProjects(pool, scope, true), listProjectClientFilters(pool, scope),
  ]).catch(() => undefined)
  if (!workspace) return <IdentityUnavailable />
  const [organisation, active, archived, clients] = workspace
  const projects = [...active.map(project => ({ ...project, archived: false })),
    ...archived.map(project => ({ ...project, archived: true }))]
  if (!organisation) notFound()
  const requested = (await searchParams).project
  const project = active.find(item => item.id === requested)
  if (requested !== undefined && !project) notFound()

  const [locale, t, { workspaceSearch, editorInspector }, home] = await Promise.all([
    getLocale(), getTranslations("workspaceSearch"), getMessages(), getTranslations("home"),
  ])
  return <RecheckOnRestore><IdentityShell wide language={locale} actions={<SignOutButton label={home("signOut")} failureLabel={home("signOutFailed")} />}>
    <Link href={`/workspace/${organisationId}`} className="workspace-back">
      <ArrowLeft size={16} aria-hidden="true" /> {organisation.name}
    </Link>
    <header className="workspace-intro">
      <h1>{t("heading", { name: organisation.name })}</h1>
      {organisation.role === "owner" && !organisation.isolated && !project &&
        <Link className="workspace-back" href={`/workspace/${organisationId}/search/organisations`}>{t("acrossOrganisations")}</Link>}
    </header>
    <NextIntlClientProvider messages={{ workspaceSearch, editorInspector: { noteReasons: editorInspector.noteReasons } }}>
      <WorkspaceSearch organisationId={organisationId} projects={projects} project={project?.id} clients={clients}
        starters={starterTemplates.map(({ id, title }) => ({ id, title }))} canFilterReview={organisation.role !== "reader"}
        canFilterRole={organisation.role === "owner" || organisation.role === "editor"} action={searchOrganisation.bind(null, organisationId)} />
    </NextIntlClientProvider>
  </IdentityShell></RecheckOnRestore>
}
