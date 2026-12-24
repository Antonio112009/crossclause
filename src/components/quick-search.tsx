// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { Search, X } from "lucide-react"
import { useTranslations } from "next-intl"
import type { MenuGroup } from "@/components/workspace-menu"
import { Button } from "@/components/ui/button"
import { usePalette } from "@/components/use-palette"
import { quickSearchQueryLimit, quickSearchTerms, type QuickSearchResults } from "@/lib/quick-search"

const typingPause = 150

/** Finds sections, projects and contracts from any organisation or project page. */
export function QuickSearch({ organisationId, places }: { organisationId: string; places: MenuGroup[] }) {
  const t = useTranslations("quickSearch")
  const { dialog, search, query, setQuery, show, close, navigate } = usePalette(() => setOpen(true))
  const [open, setOpen] = useState(false)
  // Results are null when the request failed.
  const [answer, setAnswer] = useState<{ query: string; found: QuickSearchResults | null }>()

  useEffect(() => {
    if (!open) return
    const request = new AbortController()
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch(`/api/organisations/${organisationId}/quick-search`, {
          headers: { "x-quick-search": encodeURIComponent(query) }, cache: "no-store", signal: request.signal,
        })
        const results = response.ok ? await response.json() as QuickSearchResults : null
        if (!request.signal.aborted) setAnswer({ query, found: results })
      } catch {
        if (!request.signal.aborted) setAnswer({ query, found: null })
      }
    }, query ? typingPause : 0)
    return () => {
      window.clearTimeout(timer)
      request.abort()
    }
  }, [open, organisationId, query])

  // The browser reports a dismissal later, when the search may already be open again.
  function closed() {
    if (dialog.current?.open) return
    setOpen(false)
    setAnswer(undefined)
  }

  const found = answer?.found
  const terms = quickSearchTerms(query)
  const matches = (text: string) => terms.every(term => text.toLowerCase().includes(term))
  const workspace = `/workspace/${organisationId}`
  // Answers to an earlier query stay on screen while the next one loads, so filter them by the current words.
  const sections = places.map(({ title, sections }) => ({ title: title ?? t("sections"),
    items: sections.filter(section => matches(section.label)).map(({ href, label }) => ({ href, label, detail: "" })) }))
  const projects = { title: t("projects"), items: (found?.projects ?? []).filter(project => matches(project.name))
    .map(({ id, name }) => ({ href: `${workspace}/projects/${id}`, label: name, detail: "" })) }
  const contracts = { title: t("contracts"), items: (found?.contracts ?? []).filter(contract => matches(`${contract.title} ${contract.project}`))
    .map(({ id, projectId, title, project }) => ({ href: `${workspace}/projects/${projectId}/contracts/${id}`, label: title, detail: project })) }
  // With nothing typed, recent work is more useful than a list the side menu already shows.
  const groups = (terms.length ? [...sections, projects, contracts] : [contracts, projects, ...sections]).filter(group => group.items.length)

  return <>
    <Button className="quick-search-trigger" size="sm" variant="outline" type="button" aria-label={t("open")} aria-haspopup="dialog"
      aria-keyshortcuts="Meta+K Control+K" title={t("shortcut")} onClick={show}>
      <Search aria-hidden="true" /><span>{t("title")}</span>
    </Button>
    <dialog aria-labelledby="quick-search-title" className="snapshot-dialog contract-commands" ref={dialog} onKeyDown={navigate}
      onClose={closed}>
      <header className="snapshot-header">
        <h2 id="quick-search-title">{t("title")}</h2>
        <Button size="icon-sm" variant="ghost" type="button" aria-label={t("close")} onClick={close}><X /></Button>
      </header>
      <label className="contract-command-search">
        <Search size={16} aria-hidden="true" />
        <input ref={search} type="search" aria-label={t("input")} placeholder={t("input")} maxLength={quickSearchQueryLimit}
          value={query} onChange={event => setQuery(event.target.value)} />
      </label>
      {open && <div className="contract-command-results">
        {groups.map(({ title, items }, index) => <section key={title + index} aria-label={title}>
          <h3>{title}</h3>
          {items.map(({ href, label, detail }) => <Link key={href} href={href} prefetch={false} data-command-result onClick={close}>
            {label}{detail && <span> {detail}</span>}
          </Link>)}
        </section>)}
        <p role="status">{answer?.query !== query ? t("loading") : !found ? t("unavailable") : groups.length ? "" : t("empty")}</p>
      </div>}
    </dialog>
  </>
}
