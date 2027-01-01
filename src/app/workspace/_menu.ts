// SPDX-License-Identifier: AGPL-3.0-only
import { documentConversationsEnabled } from "@/server/chat-enabled"
import type { getTranslations } from "next-intl/server"
import type { MenuGroup, WorkspaceMenuContent } from "@/lib/workspace-menu"
import type { readOrganisation } from "@/server/organisations"
import type { readProject } from "@/server/projects"

type Translate = Awaited<ReturnType<typeof getTranslations<"workspaceMenu">>>
type Organisation = Pick<NonNullable<Awaited<ReturnType<typeof readOrganisation>>>, "id" | "name" | "role">
type Project = Pick<NonNullable<Awaited<ReturnType<typeof readProject>>>, "id" | "name" | "archivedAt">

/** Lists the sections that the current role can open. Every page still checks access itself. */
export function workspaceMenu(t: Translate, { id, name, role }: Organisation, project?: Project) {
  const workspace = `/workspace/${id.toLowerCase()}`
  const owner = role === "owner"

  const organisationGroups: MenuGroup[] = [{ sections: [
    { href: workspace, label: t("projects"), exact: true, also: [workspace + "/project-deletions"] },
    { href: workspace + "/search", label: t("search") },
    ...documentConversationsEnabled() && (owner || role === "editor") ? [
      { href: workspace + "/tasks", label: t("tasks") },
      { href: workspace + "/playbooks", label: t("playbooks") },
    ] : [],
    ...owner || role === "editor" ? [{ href: workspace + "/memory", label: t("memory") }] : [],
    ...owner || role === "reviewer" ? [{ href: workspace + "/reviews", label: t("reviews") }] : [],
    ...role === "reader" ? [] : [{ href: workspace + "/questions", label: t("questions") }],
    { href: workspace + "/notifications", label: t("notifications") },
    ...owner ? [
      { href: workspace + "/clients", label: t("clients") },
      { href: workspace + "/letterheads", label: t("letterheads") },
    ] : [],
  ] }]
  if (owner) organisationGroups.push({ title: t("management"), sections: [
    { href: workspace + "/profile", label: t("profile"), also: [workspace + "/bank-details"] },
    { href: workspace + "/members", label: t("members"), also: [workspace + "/ownership"] },
    { href: workspace + "/security", label: t("security") },
    { href: workspace + "/ai", label: t("ai") },
  ] })
  if (!project) return { workspace, organisationGroups }

  const href = `${workspace}/projects/${project.id}`
  const projectMenu: WorkspaceMenuContent = { label: t("label"), back: { href: workspace, label: name }, groups: [{ title: project.name, sections: [
    { href, label: t("contracts"), exact: true, also: [href + "/contracts", href + "/open"] },
    { href: href + "/folders", label: t("folders") },
    { href: href + "/map", label: t("linkMap") },
    ...!project.archivedAt && (owner || role === "editor") ? [{ href: href + "/templates", label: t("templates") }] : [],
    ...project.archivedAt ? [] : [{ href: `${workspace}/search?project=${project.id}`, label: t("projectSearch") }],
    { href: href + "/clients", label: t("projectClients") },
    ...owner ? [
      { href: href + "/people", label: t("access") },
      { href: href + "/settings", label: t("settings") },
    ] : [],
  ] }] }
  return { workspace, organisationGroups, projectMenu }
}
