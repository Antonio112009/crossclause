// SPDX-License-Identifier: AGPL-3.0-only
import type { ReactNode } from "react"
import { cookies } from "next/headers"
import { getLocale, getTranslations } from "next-intl/server"
import { pageIdentity } from "@/app/_identity"
import { workspaceMenu } from "@/app/workspace/_menu"
import { SignOutButton } from "@/components/identity-forms"
import { IdentityShell } from "@/components/identity-shell"
import { WorkspaceFrame } from "@/components/workspace-menu"
import { menuCookie } from "@/lib/workspace-menu"
import { documentConversationsEnabled } from "@/server/chat-enabled"
import { readOrganisation, validUuid } from "@/server/organisations"
import { readProject } from "@/server/projects"

// The page has already checked access. The menu reads the current role again, so it lists only sections that role can open.
export async function WorkspaceShell({ organisationId, projectId, overview = false, strip, children }: {
  organisationId: string
  projectId?: string
  overview?: boolean
  /** Contract tabs between the top bar and the page. */
  strip?: ReactNode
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

  const { workspace, organisationGroups, projectMenu } = workspaceMenu(t, organisation, project ?? undefined)
  const frame = { overview, strip, label: t("label"), language: locale, organisationId: organisation.id, organisation: organisation.name, actions,
    hidden: saved.get(menuCookie)?.value === "hidden" }

  if (project && projectMenu) return <WorkspaceFrame {...frame} {...projectMenu} project={{ name: project.name, href: `${workspace}/projects/${project.id}` }}
    places={[...projectMenu.groups, ...organisationGroups]} notifications={{
      href: workspace + "/notifications", label: t("notifications"),
      actor: documentConversationsEnabled() && (organisation.role === "owner" || organisation.role === "editor") ? actorId : undefined,
    }}>{children}</WorkspaceFrame>

  return <WorkspaceFrame {...frame} back={{ href: "/workspace", label: t("organisations") }} groups={organisationGroups}
    places={organisationGroups}>{children}</WorkspaceFrame>
}
