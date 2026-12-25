// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useState } from "react"
import { Plus, Search, X } from "lucide-react"
import { useTranslations } from "next-intl"
import { Button } from "@/components/ui/button"
import { usePalette } from "@/components/use-palette"
import { useQuickSearch } from "@/components/use-quick-search"
import { quickSearchQueryLimit, quickSearchTerms } from "@/lib/quick-search"

/** Opens another contract beside the current one, starting with the contracts of the same project. */
export function ContractPicker({ organisationId, project, contractHref, canCreate, unsaved }: {
  organisationId: string
  project: { id: string; name: string; href: string }
  contractHref: string
  canCreate: boolean
  unsaved: boolean
}) {
  const t = useTranslations("contractPicker")
  const tabText = useTranslations("palette")
  const [blocked, setBlocked] = useState(false)
  const [open, setOpen] = useState(false)
  const { dialog, search, query, setQuery, show, close, navigate } = usePalette({ opened: () => setOpen(true), shortcut: false })
  const { answer, reset } = useQuickSearch({ open, organisationId, query, project: project.id })
  const terms = quickSearchTerms(query)
  const contracts = (answer?.found?.contracts ?? []).map(contract => ({
    ...contract, href: `/workspace/${organisationId}/projects/${contract.projectId}/contracts/${contract.id}`,
  })).filter(({ href, title, project }) => href.toLowerCase() !== contractHref.toLowerCase() &&
    terms.every(term => `${title} ${project}`.toLowerCase().includes(term)))
  const here = contracts.filter(contract => contract.projectId === project.id.toLowerCase())
  const elsewhere = contracts.filter(contract => contract.projectId !== project.id.toLowerCase())

  return <>
    <Button className="contract-picker-trigger" size="sm" variant="ghost" type="button" aria-label={t("open")} title={t("open")}
      aria-haspopup="dialog" onClick={show}><Plus aria-hidden="true" /><span>{t("trigger")}</span></Button>
    <dialog aria-labelledby="contract-picker-title" className="snapshot-dialog contract-commands" ref={dialog} onKeyDown={navigate}
      onClose={() => {
        if (dialog.current?.open) return
        setOpen(false)
        setBlocked(false)
        reset()
      }}>
      <header className="snapshot-header">
        <h2 id="contract-picker-title">{t("open")}</h2>
        <Button size="icon-sm" variant="ghost" type="button" aria-label={t("close")} onClick={close}><X /></Button>
      </header>
      <label className="contract-command-search">
        <Search size={16} aria-hidden="true" />
        <input ref={search} type="search" aria-label={t("input")} placeholder={t("input")} maxLength={quickSearchQueryLimit}
          value={query} onChange={event => setQuery(event.target.value)} />
      </label>
      {blocked && unsaved && <p role="alert" className="contract-picker-blocked">{tabText("tabSwitchBlocked")}</p>}
      {open && <div className="contract-command-results" onClick={event => {
        if (!unsaved || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
        event.preventDefault()
        setBlocked(true)
      }}>
        {here.length > 0 && <section aria-label={project.name}>
          <h3>{project.name}</h3>
          {here.map(({ href, title }) => <a key={href} href={href} data-command-result>{title}</a>)}
        </section>}
        {elsewhere.length > 0 && <section aria-label={t("elsewhere")}>
          <h3>{t("elsewhere")}</h3>
          {elsewhere.map(({ href, title, project }) => <a key={href} href={href} data-command-result>{title}<span> {project}</span></a>)}
        </section>}
        <p role="status">{answer?.query !== query ? t("loading") : !answer.found ? t("unavailable") : contracts.length ? "" : t("empty")}</p>
        <section aria-label={t("more")}>
          <h3>{t("more")}</h3>
          <a href={project.href} data-command-result>{t("all")}</a>
          {canCreate && <a href={project.href + "#quick-draft-title"} data-command-result>{t("create")}</a>}
        </section>
      </div>}
    </dialog>
  </>
}
