// SPDX-License-Identifier: AGPL-3.0-only
import type { ReactNode } from "react"
import { cookies } from "next/headers"
import { getLocale, getTranslations } from "next-intl/server"
import { pageIdentity } from "@/app/_identity"
import { SignOutButton } from "@/components/identity-forms"
import { IdentityShell } from "@/components/identity-shell"
import { WorkspaceFrame, type MenuGroup } from "@/components/workspace-menu"
import { menuCookie } from "@/lib/workspace-menu"
import { readOrganisation, validUuid } from "@/server/organisations"
import { readProject } from "@/server/projects"

// The page has already checked access. The menu reads the current role again, so it lists only sections that role can open.
export async function WorkspaceShell({ organisationId, projectId, overview = false, children }: {
  organisationId: string
  projectId?: string
  overview?: boolean
  children: ReactNode
}) {
  const identity = await pageIdentity()
  const actorId = identity?.session?.user.id
  const pool = identity?.runtime.applicationPool
  const scope = actorId && validUuid(organisationId) && (!projectId || validUuid(projectId)) && { organisationId, actorId }
  const [names, locale, t, home, saved] = await Promise.all([
    scope && pool ? Promise.all([
      readOrganisation(pool, scope), projectId ? readProject(pool, scope, projectId) : null,
    ]).catch(() => null) : null,
    getLocale(), getTranslations("workspaceMenu"), getTranslations("home"), cookies(),
  ])
  const actions = <SignOutButton label={home("signOut")} failureLabel={home("signOutFailed")} />
  const [organisation, project] = names ?? []
  if (!organisation) {
    return <IdentityShell wide language={locale} actions={actions}>{children}</IdentityShell>
  }

  const workspace = `/workspace/${organisationId.toLowerCase()}`
  const { role } = organisation
  const owner = role === "owner"
  const notifications = { href: workspace + "/notifications", label: t("notifications") }
  const frame = { overview, label: t("label"), language: locale, organisationId: organisation.id, organisation: organisation.name, actions,
    hidden: saved.get(menuCookie)?.value === "hidden" }

  const organisationGroups: MenuGroup[] = [{ sections: [
    { href: workspace, label: t("projects"), exact: true, also: [workspace + "/project-deletions"] },
    { href: workspace + "/search", label: t("search") },
    ...owner || role === "reviewer" ? [{ href: workspace + "/reviews", label: t("reviews") }] : [],
    ...role === "reader" ? [] : [{ href: workspace + "/questions", label: t("questions") }],
    notifications,
    ...owner ? [
      { href: workspace + "/clients", label: t("clients") },
      { href: workspace + "/letterheads", label: t("letterheads") },
    ] : [],
  ] }]
  if (owner) organisationGroups.push({ title: t("management"), sections: [
    { href: workspace + "/profile", label: t("profile"), also: [workspace + "/bank-details"] },
    { href: workspace + "/members", label: t("members"), also: [workspace + "/ownership"] },
    { href: workspace + "/security", label: t("security") },
  ] })

  if (project) {
    const href = `${workspace}/projects/${project.id}`
    const groups: MenuGroup[] = [{ title: project.name, sections: [
      { href, label: t("contracts"), exact: true, also: [href + "/contracts"] },
      { href: href + "/folders", label: t("folders") },
      { href: href + "/map", label: t("linkMap") },
      ...!project.archivedAt && (owner || role === "editor") ? [{ href: href + "/templates", label: t("templates") }] : [],
      ...project.archivedAt ? [] : [{ href: `${workspace}/search?project=${project.id}`, label: t("projectSearch") }],
      { href: href + "/clients", label: t("projectClients") },
      ...owner ? [
        { href: href + "/people", label: t("access") },
        { href: href + "/settings", label: t("settings") },
      ] : [],
    ] }]
    return <WorkspaceFrame {...frame} project={{ name: project.name, href }} back={{ href: workspace, label: organisation.name }} groups={groups}
      places={[...groups, ...organisationGroups]} notifications={notifications}>{children}</WorkspaceFrame>
  }

  return <WorkspaceFrame {...frame} back={{ href: "/workspace", label: t("organisations") }} groups={organisationGroups}
    places={organisationGroups}>{children}</WorkspaceFrame>
}
