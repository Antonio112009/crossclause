// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react"
import { flushSync } from "react-dom"
import { Columns2, X } from "lucide-react"
import { useTranslations } from "next-intl"
import { Button, buttonVariants } from "@/components/ui/button"
import { contractComparisonHref, contractTabLimit, readContractTab, type ContractTab, type ContractTabScope } from "@/lib/contract-tabs"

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

export function useContractTabs(scope: ContractTabScope | undefined, projectHref: string | undefined, unsaved: boolean) {
  const current = scope?.current
  const storageKey = scope?.storageKey
  const organisationId = scope?.organisationId
  const [tabs, setTabs] = useState<ContractTab[]>(current ? [current] : [])
  const [checking, setChecking] = useState(false)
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
      const tracked = paths.includes(current.href) ? paths : [...paths.slice(-(contractTabLimit - 1)), current.href]
      persistPaths(storageKey, tracked)
      rememberActiveTab(storageKey, current.href)
      setTabs([current])
      setChecking(tracked.length > 1)
      if (tracked.length <= 1) return
      try {
        const verified = await requestTabs(organisationId, tracked, controller.signal)
        if (!verified || controller.signal.aborted) return
        const currentPaths = storedPaths(storageKey, organisationId)
        const available = new Map(verified.map(tab => [tab.href, tab]))
        available.set(current.href, current)
        persistPaths(storageKey, currentPaths.filter(href => !tracked.includes(href) || available.has(href)))
        setTabs(tracked.flatMap(href => {
          const tab = available.get(href)
          return tab && (href === current.href || currentPaths.includes(href)) ? [tab] : []
        }))
      } catch {
        // Other tab labels stay hidden until a successful access check.
      } finally {
        if (!controller.signal.aborted) setChecking(false)
      }
    }

    void refresh()
    window.addEventListener("focus", refresh)
    function restored(event: PageTransitionEvent) { if (event.persisted) void refresh() }
    window.addEventListener("pageshow", restored)
    return () => {
      window.removeEventListener("focus", refresh)
      window.removeEventListener("pageshow", restored)
      pending?.abort()
    }
  }, [scope])

  useEffect(() => {
    if (!unsaved) setBlockedAction(undefined)
  }, [unsaved])

  function open(href: string) {
    if (href === current?.href || !tabs.some(tab => tab.href === href)) return
    if (unsaved) setBlockedAction("switch")
    else window.location.assign(href)
  }

  function close(href: string, trigger: HTMLButtonElement) {
    if (!current || !storageKey || !organisationId || !projectHref) return
    if (href === current.href && unsaved) {
      setBlockedAction("close")
      return
    }
    const active = href === current.href
    const paths = storedPaths(storageKey, organisationId).filter(path => path !== href)
    const remaining = tabs.filter(tab => tab.href !== href)

    function finish(destination?: string) {
      if (!current || !storageKey || !organisationId || !projectHref) return
      persistPaths(storageKey, storedPaths(storageKey, organisationId).filter(path => path !== href))
      forgetActiveTab(storageKey, href)
      setTabs(tabs => tabs.filter(tab => tab.href !== href))
      if (active) window.location.assign(destination ?? projectHref)
      else {
        rememberActiveTab(storageKey, current.href)
        trigger.closest("nav")?.querySelector<HTMLAnchorElement>('[aria-current="page"]')?.focus()
        // The strip goes away with its second tab, and the title takes its place beside the project link.
        requestAnimationFrame(() => {
          if (document.activeElement === document.body) document.querySelector<HTMLAnchorElement>(".breadcrumbs > a")?.focus()
        })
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

  // The strip keeps its place while access to the other tabs is checked again.
  return { tabs, strip: checking || tabs.length > 1, open, close, blockedAction: unsaved ? blockedAction : undefined }
}

export function ContractTabs({ scope, navigation, picker }: {
  picker: ReactNode
  scope: ContractTabScope
  navigation: ReturnType<typeof useContractTabs>
}) {
  const t = useTranslations("palette")
  const text = useTranslations("editorTabs")
  const { current, organisationId } = scope
  const { tabs, open, close, blockedAction } = navigation

  return <nav className="contract-tabs" aria-label={text("label")}>
    <ul>
      {tabs.map(tab => {
        const label = tab.revision ? t("tabRevision", { title: tab.title, revision: tab.revision }) : tab.title
        return <li key={tab.href} data-active={tab.href === current.href}>
          <a href={tab.href} aria-current={tab.href === current.href ? "page" : undefined} aria-label={label} title={label}
            onClick={event => {
              if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
              event.preventDefault()
              open(tab.href)
            }}>
            <span>{tab.title}</span>
            {tab.revision && <small>{text("revision", { revision: tab.revision })}</small>}
          </a>
          {tab.href.split("?", 1)[0] !== current.href.split("?", 1)[0] &&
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
    </ul>
    {picker}
    {blockedAction && <p role="status">{t(blockedAction === "close" ? "tabCloseBlocked" : "tabSwitchBlocked")}</p>}
  </nav>
}
