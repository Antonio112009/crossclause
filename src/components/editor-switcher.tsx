// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useId, useRef, useState } from "react"
import { ArrowUpRight, Building2, Check, ChevronDown, FileText, FolderOpen, Search, X } from "lucide-react"
import { useTranslations } from "next-intl"
import type { useContractTabs } from "@/components/contract-tabs"
import { Button } from "@/components/ui/button"
import { usePalette } from "@/components/use-palette"
import { newContractTabHref, readContractTab, type ContractTabScope } from "@/lib/contract-tabs"
import { quickSearchQueryLimit, quickSearchTerms } from "@/lib/quick-search"
import "./editor-switcher.css"

type SwitcherProps = {
  organisation: string
  project: string
  projectHref: string
  scope: ContractTabScope
  navigation: Pick<ReturnType<typeof useContractTabs>, "tabs">
  unsaved: boolean
}

export function EditorSwitcher(props: SwitcherProps) {
  const t = useTranslations("editorSwitcher")
  const heading = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  const [visible, setVisible] = useState(false)
  const { dialog, search, query, setQuery, show, close, navigate } = usePalette({
    shortcut: false, opened: () => setVisible(true),
  })

  return <>
    <Button ref={trigger} type="button" size="icon-sm" variant="ghost" className="editor-switcher-trigger"
      aria-label={t("open")} title={t("open")} aria-haspopup="dialog" aria-expanded={visible} onClick={show}>
      <ChevronDown aria-hidden="true" />
    </Button>
    <dialog className="snapshot-dialog editor-switcher" ref={dialog} aria-labelledby={heading}
      onKeyDown={navigate} onClose={() => {
        if (dialog.current?.open) return
        setVisible(false)
        setQuery("")
        trigger.current?.focus({ preventScroll: true })
      }}>
      <header className="snapshot-header">
        <h2 id={heading}>{t("open")}</h2>
        <Button size="icon-sm" variant="ghost" type="button" aria-label={t("close")} onClick={close}>
          <X aria-hidden="true" />
        </Button>
      </header>
      <label className="contract-command-search">
        <Search aria-hidden="true" />
        <input ref={search} type="search" value={query} onChange={event => setQuery(event.target.value)}
          aria-label={t("search")} placeholder={t("search")} maxLength={quickSearchQueryLimit} />
      </label>
      {visible && <Destinations {...props} query={query} close={close} />}
    </dialog>
  </>
}

function Destinations({ organisation, project, projectHref, scope, navigation, unsaved, query, close }:
  SwitcherProps & { query: string; close: () => void }) {
  const t = useTranslations("editorSwitcher")
  const palette = useTranslations("palette")
  const quick = useTranslations("quickSearch")
  const terms = quickSearchTerms(query)
  const matches = (value: string) => terms.every(term => value.toLowerCase().includes(term))
  const workspace = "/workspace/" + scope.organisationId
  function visit(href: string) {
    window.open(href, "_blank", "noopener,noreferrer")
    close()
  }

  // Derive labels directly from the tab strip so they disappear during an access recheck.
  const projects = new Map([[projectHref.toLowerCase(), project]])
  const contracts = navigation.tabs.flatMap(tab => {
    const path = readContractTab(tab.href, scope.organisationId)
    if (!path) return []
    projects.set(workspace + "/projects/" + path.projectId, tab.projectName)
    const title = tab.revision ? palette("tabRevision", { title: tab.title, revision: tab.revision }) : tab.title
    return matches(title + " " + tab.projectName) ? [{ title, tab }] : []
  })
  const places = [...projects].filter(([, name]) => matches(name))
  const showOrganisation = matches(organisation)

  return <>
    {unsaved && <p className="editor-switcher-warning" role="status">{t("unsaved")}</p>}
    <div className="editor-switcher-results">
      {contracts.length > 0 && <section>
        <h3>{palette("tabs")}</h3>
        {contracts.map(({ title, tab }) => {
          const current = tab.href === scope.current.href
          return <button key={tab.href} type="button" data-command-result disabled={unsaved || current}
            aria-current={current ? "page" : undefined} aria-label={title + " · " + tab.projectName}
            title={current ? undefined : t("newTab")} onClick={() => visit(tab.href)}>
            <FileText aria-hidden="true" />
            <span>{title}<small>{tab.projectName}</small></span>
            {current ? <strong><Check aria-hidden="true" />{t("current")}</strong> : <ArrowUpRight aria-hidden="true" />}
          </button>
        })}
      </section>}
      {(showOrganisation || places.length > 0) && <section>
        <h3>{quick("projects")}</h3>
        {showOrganisation && <button type="button" data-command-result disabled={unsaved}
          title={t("newTab")} onClick={() => visit(workspace)}>
          <Building2 aria-hidden="true" />{organisation}<ArrowUpRight aria-hidden="true" />
        </button>}
        {places.map(([href, name]) => <button key={href} type="button" data-command-result disabled={unsaved}
          title={t("newTab")} onClick={() => visit(href)}>
          <FolderOpen aria-hidden="true" />{name}<ArrowUpRight aria-hidden="true" />
        </button>)}
      </section>}
      {!contracts.length && !places.length && !showOrganisation && <p role="status">{quick("empty")}</p>}
    </div>
    <footer>
      <Button type="button" variant="outline" size="sm" disabled={unsaved} title={t("newTab")} onClick={() => visit(newContractTabHref(projectHref))}>
        <FolderOpen data-icon="inline-start" aria-hidden="true" />{t("browse")}
        <ArrowUpRight data-icon="inline-end" aria-hidden="true" />
      </Button>
    </footer>
  </>
}
