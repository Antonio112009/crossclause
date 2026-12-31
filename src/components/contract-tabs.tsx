// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from "react"
import { flushSync } from "react-dom"
import { Columns2, Plus, X } from "lucide-react"
import { useTranslations } from "next-intl"
import { Button, buttonVariants } from "@/components/ui/button"
import { pruneTabViews } from "@/lib/contract-tab-view"
import { contractComparisonHref, contractTabLimit, newContractTabHref, readContractTab, type ContractTab, type ContractTabStrip } from "@/lib/contract-tabs"

function storedPaths(key: string, organisationId: string) {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? "[]")
    if (!Array.isArray(value)) return []
    return Array.from(new Set(value.slice(0, contractTabLimit).flatMap(entry => {
      const target = readContractTab(entry, organisationId)
      return target ? [target.href] : []
    })))
  } catch {
    return []
  }
}

function persistPaths(key: string, paths: string[]) {
  pruneTabViews(key, paths)
  try {
    const next = JSON.stringify(paths)
    if (localStorage.getItem(key) !== next) localStorage.setItem(key, next)
  } catch {
    // The active contract remains usable with browser storage disabled.
  }
}

async function requestTabs(organisationId: string, paths: string[], signal: AbortSignal) {
  const query = new URLSearchParams(paths.map(href => ["tab", href]))
  const response = await fetch(`/api/organisations/${organisationId}/contract-tabs?${query}`, { cache: "no-store", signal })
  if (!response.ok) return undefined
  const data: { tabs: ContractTab[] } = await response.json()
  return data.tabs
}

function rememberActiveTab(storageKey: string, href: string) {
  if (document.hidden) return
  try {
    localStorage.setItem(storageKey + ":active", href)
  } catch {
    // The active contract remains usable with browser storage disabled.
  }
}

function forgetActiveTab(storageKey: string, href: string) {
  try {
    const key = storageKey + ":active"
    if (localStorage.getItem(key) === href) localStorage.removeItem(key)
  } catch {
    // Tab controls remain usable with browser storage disabled.
  }
}

export function ResumeContractTab({ organisationId, storageKey }: { organisationId: string; storageKey: string }) {
  const t = useTranslations("palette")
  const [tab, setTab] = useState<ContractTab>()

  useEffect(() => {
    let pending: AbortController | undefined
    async function refresh() {
      pending?.abort()
      const controller = new AbortController()
      pending = controller
      setTab(undefined)
      try {
        const path = readContractTab(localStorage.getItem(storageKey + ":active"), organisationId)
        if (!path) return
        const tabs = await requestTabs(organisationId, [path.href], controller.signal)
        if (!tabs || controller.signal.aborted) return
        setTab(tabs.find(candidate => candidate.href === path.href))
      } catch {
        // The workspace remains usable without the resume link.
      }
    }

    function cache(event: PageTransitionEvent) {
      if (!event.persisted) return
      pending?.abort()
      flushSync(() => setTab(undefined))
    }
    function restored(event: PageTransitionEvent) { if (event.persisted) void refresh() }

    void refresh()
    window.addEventListener("focus", refresh)
    window.addEventListener("pagehide", cache)
    window.addEventListener("pageshow", restored)
    return () => {
      pending?.abort()
      window.removeEventListener("focus", refresh)
      window.removeEventListener("pagehide", cache)
      window.removeEventListener("pageshow", restored)
    }
  }, [organisationId, storageKey])

  if (!tab) return null
  const title = tab.revision ? t("tabRevision", { title: tab.title, revision: tab.revision }) : tab.title
  return <a className="workspace-back" href={tab.href}>{t("resumeTab", { title })}</a>
}

export function useContractTabs(scope: ContractTabStrip | undefined, projectHref: string | undefined, unsaved: boolean,
  rememberView?: () => void) {
  const current = scope?.current
  const storageKey = scope?.storageKey
  const organisationId = scope?.organisationId
  const [tabs, setTabs] = useState<ContractTab[]>(current ? [current] : [])
  const [blockedAction, setBlockedAction] = useState<"close" | "switch">()
  const closing = useRef<AbortController>(null)
  const latestUnsaved = useRef(unsaved)

  useLayoutEffect(() => { latestUnsaved.current = unsaved }, [unsaved])
  useEffect(() => () => closing.current?.abort(), [scope])


  useEffect(() => {
    if (!scope) return
    const { current, storageKey, organisationId } = scope
    let pending: AbortController | undefined
    async function refresh() {
      pending?.abort()
      const controller = new AbortController()
      pending = controller
      const paths = storedPaths(storageKey, organisationId)
      const tracked = !current || paths.includes(current.href) ? paths : [...paths.slice(-(contractTabLimit - 1)), current.href]
      persistPaths(storageKey, tracked)
      if (current) rememberActiveTab(storageKey, current.href)
      setTabs(current ? [current] : [])
      if (!tracked.some(href => href !== current?.href)) return
      try {
        const verified = await requestTabs(organisationId, tracked, controller.signal)
        if (!verified || controller.signal.aborted) return
        const currentPaths = storedPaths(storageKey, organisationId)
        const available = new Map(verified.map(tab => [tab.href, tab]))
        if (current) available.set(current.href, current)
        persistPaths(storageKey, currentPaths.filter(href => !tracked.includes(href) || available.has(href)))
        setTabs(tracked.flatMap(href => {
          const tab = available.get(href)
          return tab && (href === current?.href || currentPaths.includes(href)) ? [tab] : []
        }))
      } catch {
        // Other tab labels stay hidden until a successful access check.
      }
    }

    function cache(event: PageTransitionEvent) {
      if (!event.persisted) return
      pending?.abort()
      flushSync(() => setTabs(current ? [current] : []))
    }
    function restored(event: PageTransitionEvent) { if (event.persisted) void refresh() }

    void refresh()
    window.addEventListener("focus", refresh)
    window.addEventListener("pagehide", cache)
    window.addEventListener("pageshow", restored)
    return () => {
      window.removeEventListener("focus", refresh)
      window.removeEventListener("pagehide", cache)
      window.removeEventListener("pageshow", restored)
      pending?.abort()
    }
  }, [scope])

  useEffect(() => {
    if (!unsaved) setBlockedAction(undefined)
  }, [unsaved])

  function switchTo(href: string) {
    if (unsaved) return setBlockedAction("switch")
    rememberView?.()
    window.location.assign(href)
  }

  function open(href: string) {
    if (href !== current?.href && tabs.some(tab => tab.href === href)) switchTo(href)
  }

  function add() {
    if (projectHref) switchTo(newContractTabHref(projectHref))
  }

  function close(href: string, trigger: HTMLButtonElement) {
    if (!storageKey || !organisationId || !projectHref) return
    const active = href === current?.href
    if (active && unsaved) {
      setBlockedAction("close")
      return
    }
    const paths = storedPaths(storageKey, organisationId).filter(path => path !== href)
    const remaining = tabs.filter(tab => tab.href !== href)

    function finish(destination?: string) {
      if (!storageKey || !organisationId || !projectHref) return
      persistPaths(storageKey, storedPaths(storageKey, organisationId).filter(path => path !== href))
      forgetActiveTab(storageKey, href)
      setTabs(tabs => tabs.filter(tab => tab.href !== href))
      // Closing the last contract leaves a new tab rather than taking the reader out to the project.
      if (active) window.location.assign(destination ?? newContractTabHref(projectHref))
      else {
        if (current) rememberActiveTab(storageKey, current.href)
        trigger.closest("nav")?.querySelector<HTMLAnchorElement>('[aria-current="page"]')?.focus()
      }
    }

    if (!active || remaining.length || !paths.length) {
      finish(remaining.at(-1)?.href)
      return
    }

    if (closing.current) return
    const controller = new AbortController()
    closing.current = controller
    // A close can arrive before the first scoped tab lookup finishes.
    void requestTabs(organisationId, paths, controller.signal).catch(() => undefined).then(verified => {
      if (controller.signal.aborted) return
      if (latestUnsaved.current) {
        setBlockedAction("close")
        return
      }
      const tracked = storedPaths(storageKey, organisationId)
      const next = paths.findLast(path => tracked.includes(path) && verified?.some(tab => tab.href === path))
      finish(next)
    }).finally(() => {
      if (closing.current === controller) closing.current = null
    })
  }

  return { tabs, open, add, close, blockedAction: unsaved ? blockedAction : undefined }
}

export function ContractTabs({ scope, projectHref, navigation, children }: {
  children?: ReactNode
  scope: ContractTabStrip
  projectHref: string
  navigation: ReturnType<typeof useContractTabs>
}) {
  const t = useTranslations("palette")
  const text = useTranslations("editorTabs")
  const { current, organisationId } = scope
  const { tabs, open, add, close, blockedAction } = navigation
  const newTab = newContractTabHref(projectHref)
  const list = useRef<HTMLUListElement>(null)

  useEffect(() => {
    list.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: "nearest", inline: "nearest" })
  }, [tabs])

  function follow(event: MouseEvent, action: () => void) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    event.preventDefault()
    action()
  }

  return <nav className="contract-tabs" aria-label={text("label")}>
    <ul ref={list}>
      {tabs.map(tab => {
        const title = tab.revision ? t("tabRevision", { title: tab.title, revision: tab.revision }) : tab.title
        const tooltip = `${title} · ${tab.projectName}`
        const showProject = tabs.some(other => other.projectName !== tab.projectName &&
          other.title.toLowerCase() === tab.title.toLowerCase())
        const label = showProject ? tooltip : title
        return <li key={tab.href} data-active={tab.href === current?.href}>
          <a href={tab.href} aria-current={tab.href === current?.href ? "page" : undefined} aria-label={label} title={tooltip}
            onClick={event => follow(event, () => open(tab.href))}>
            <span>{tab.title}</span>
            {tab.revision && <small>{text("revision", { revision: tab.revision })}</small>}
            {showProject && <span className="tab-project">{tab.projectName}</span>}
          </a>
          {current && tab.href.split("?", 1)[0] !== current.href.split("?", 1)[0] &&
            <a className={buttonVariants({ size: "icon-xs", variant: "ghost" })}
              href={contractComparisonHref(organisationId, current.href, tab.href)} target="_blank" rel="noopener"
              aria-label={text("compareNewTab", { title: label })} title={text("compare", { title: label })}>
              <Columns2 aria-hidden="true" />
            </a>}
          <Button size="icon-xs" type="button" variant="ghost" aria-label={text("close", { title: label })} onClick={event => close(tab.href, event.currentTarget)}>
            <X aria-hidden="true" />
          </Button>
        </li>
      })}
      {!current && <li data-active="true">
        <a href={newTab} aria-current="page"><span>{text("newTab")}</span></a>
        <a className={buttonVariants({ size: "icon-xs", variant: "ghost" })} href={tabs.at(-1)?.href ?? projectHref}
          aria-label={text("close", { title: text("newTab") })}><X aria-hidden="true" /></a>
      </li>}
    </ul>
    {current && <a className={buttonVariants({ size: "sm", variant: "ghost", className: "contract-tab-new" })} href={newTab} aria-label={text("newTab")} title={text("newTabHint")}
      onClick={event => follow(event, add)}><Plus aria-hidden="true" /><span>{text("newTab")}</span></a>}
    {children}
    {blockedAction && <p role="status">{t(blockedAction === "close" ? "tabCloseBlocked" : "tabSwitchBlocked")}</p>}
  </nav>
}
