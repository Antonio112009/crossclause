// SPDX-License-Identifier: AGPL-3.0-only
import Link from "next/link"
import { getTranslations } from "next-intl/server"
import { Contact, Files, Folder, FolderOpen, FolderTree, Search, Settings2, Users } from "lucide-react"
import { projectFoldersHref } from "@/lib/project-folders"
import { FolderBranch, FolderDropLink } from "@/app/workspace/[organisationId]/projects/[projectId]/folders/folder-drag"

type TreeEntry = { id: string; path: string[]; ancestors: string[] }

export async function ProjectNavigation({ organisationId, projectId, archived, owner, entries, selected, canMove }: {
  organisationId: string
  projectId: string
  archived: boolean
  owner: boolean
  entries: TreeEntry[]
  selected?: string
  canMove: boolean
}) {
  const t = await getTranslations("project")
  const base = `/workspace/${organisationId}/projects/${projectId}`
  const branches = new Map<string, TreeEntry[]>()
  const trail = new Set(entries.find(entry => entry.id === selected)?.ancestors)
  for (const entry of entries) {
    const parent = entry.ancestors.at(-2) ?? "root"
    if (!branches.has(parent)) branches.set(parent, [])
    branches.get(parent)!.push(entry)
  }

  function branch(parent: string) {
    const rows = branches.get(parent)
    if (!rows) return null
    return <ul>{rows.map(({ id, path }) => {
      const name = path.at(-1)!
      const Icon = trail.has(id) ? FolderOpen : Folder
      return <FolderBranch key={id} active={trail.has(id)} initiallyOpen={!selected && path.length === 1} label={t("disclosure", { name })}
        link={<FolderDropLink folder={id} canMove={canMove && selected !== id} href={projectFoldersHref(base, id)}
          prefetch={false} aria-current={selected === id ? "page" : undefined} title={path.join(" / ")}>
          <Icon aria-hidden="true" /><span>{name}</span>
        </FolderDropLink>}>
        {branch(id)}
      </FolderBranch>
    })}</ul>
  }

  return <nav className="frame-links library-nav" aria-label={t("navigation")}>
    <Link href={base} aria-current={!selected ? "page" : undefined}><Files />{t("contracts")}</Link>
    <section aria-label={t("folders")} className="library-tree">
      <FolderDropLink folder="root" canMove={canMove && selected !== "root"} href={projectFoldersHref(base)}
        aria-current={selected === "root" ? "page" : undefined} aria-label={t("folders")}>
        <FolderTree /><span>{t("folders")}<small>{t("root")}</small></span>
      </FolderDropLink>
      {branch("root") ?? <p>{t("noFolders")}</p>}
    </section>
    <div className="library-tools">
      {!archived && <Link href={`/workspace/${organisationId}/search?project=${projectId}`}><Search />{t("search")}</Link>}
      <Link href={base + "/clients"}><Contact />{t("clients")}</Link>
      {owner && <>
        <Link href={base + "/people"}><Users />{t("access")}</Link>
        <Link href={base + "/settings"}><Settings2 />{t("settings")}</Link>
      </>}
    </div>
  </nav>
}
