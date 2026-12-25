// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useMemo, useState } from "react"
import { FilePlus2, FileText, FolderOpen, Search } from "lucide-react"
import { useTranslations } from "next-intl"
import { ContractTabs, useContractTabs } from "@/components/contract-tabs"
import { buttonVariants } from "@/components/ui/button"
import { useQuickSearch } from "@/components/use-quick-search"
import { contractListLimit, quickSearchQueryLimit, quickSearchTerms } from "@/lib/quick-search"

export function NewTabStrip({ organisationId, storageKey, projectHref }: { organisationId: string; storageKey: string; projectHref: string }) {
  const scope = useMemo(() => ({ organisationId, storageKey }), [organisationId, storageKey])
  return <ContractTabs scope={scope} projectHref={projectHref} navigation={useContractTabs(scope, projectHref, false)} />
}

/** Fills a new tab with the contracts to open, starting with those of the current project. */
export function ContractChooser({ organisationId, project, canCreate }: {
  organisationId: string
  project: { id: string; name: string; href: string }
  canCreate: boolean
}) {
  const t = useTranslations("contractPicker")
  const [query, setQuery] = useState("")
  const { answer } = useQuickSearch({ open: true, organisationId, query, project: project.id })
  const terms = quickSearchTerms(query)
  // Answers to an earlier query stay on screen while the next one loads, so filter them by the current words.
  const contracts = (answer?.found?.contracts ?? []).filter(({ title, project }) =>
    terms.every(term => `${title} ${project}`.toLowerCase().includes(term)))
  const more = (answer?.found?.contracts.length ?? 0) >= contractListLimit
  const groups = [
    { title: project.name, items: contracts.filter(contract => contract.projectId === project.id) },
    { title: t("elsewhere"), items: contracts.filter(contract => contract.projectId !== project.id) },
  ].filter(group => group.items.length)

  return <div className="contract-chooser">
    <h1>{t("open")}</h1>
    <div className="contract-chooser-find">
      <label className="contract-command-search">
        <Search size={16} aria-hidden="true" />
        <input type="search" aria-label={t("input")} placeholder={t("input")} maxLength={quickSearchQueryLimit} autoFocus
          value={query} onChange={event => setQuery(event.target.value)} />
      </label>
      {canCreate && <a className={buttonVariants()} href={project.href + "/contracts/new"}><FilePlus2 aria-hidden="true" />{t("create")}</a>}
      <a className={buttonVariants({ variant: "outline" })} href={project.href}><FolderOpen aria-hidden="true" />{t("all")}</a>
    </div>
    {groups.map(({ title, items }, index) => <section key={title + index} aria-label={title}>
      <h2>{title}</h2>
      <ul className="organisation-list">{items.map(({ id, projectId, title, project: name }) => <li key={id}>
        <a className="organisation-link" href={`/workspace/${organisationId}/projects/${projectId}/contracts/${id}`}>
          <span className="file-icon" aria-hidden="true"><FileText size={20} /></span>
          <span className="organisation-title"><strong>{title}</strong>{projectId !== project.id && <span>{name}</span>}</span>
        </a>
      </li>)}</ul>
    </section>)}
    <p role="status">{answer?.query !== query ? t("loading") : !answer.found ? t("unavailable") : !contracts.length ? t("empty") : more ? t("more", { count: contractListLimit }) : ""}</p>
  </div>
}
