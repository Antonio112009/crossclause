// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useEffect, useState } from "react"
import { Columns2, X } from "lucide-react"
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

export function ContractTabs({ scope, projectHref, unsaved }: {
  scope: ContractTabScope
  projectHref: string
  unsaved: boolean
}) {
  const { current, storageKey, organisationId } = scope
  const [tabs, setTabs] = useState<ContractTab[]>([current])
  const [blockedAction, setBlockedAction] = useState<"close" | "switch">()

  useEffect(() => {
    let pending: AbortController | undefined
    async function refresh() {
      pending?.abort()
      const controller = new AbortController()
      pending = controller
      const paths = storedPaths(storageKey, organisationId)
      const tracked = paths.includes(current.href) ? paths : [...paths.slice(-(contractTabLimit - 1)), current.href]
      persistPaths(storageKey, tracked)
      setTabs([current])
      if (tracked.length <= 1) return
      const parameters = new URLSearchParams(tracked.map(href => ["tab", href]))
      try {
        const response = await fetch(`/api/organisations/${organisationId}/contract-tabs?${parameters}`, {
          cache: "no-store", signal: controller.signal,
        })
        if (!response.ok) return
        const data: { tabs: ContractTab[] } = await response.json()
        if (controller.signal.aborted) return
        const currentPaths = storedPaths(storageKey, organisationId)
        const available = new Map(data.tabs.map(tab => [tab.href, tab]))
        available.set(current.href, current)
        persistPaths(storageKey, currentPaths.filter(href => !tracked.includes(href) || available.has(href)))
        setTabs(tracked.flatMap(href => {
          const tab = available.get(href)
          return tab && (href === current.href || currentPaths.includes(href)) ? [tab] : []
        }))
      } catch {
        // Other tab labels stay hidden until a successful access check.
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
  }, [current, storageKey, organisationId])

  useEffect(() => {
    if (!unsaved) setBlockedAction(undefined)
  }, [unsaved])

  function close(href: string, trigger: HTMLButtonElement) {
    if (href === current.href && unsaved) {
      setBlockedAction("close")
      return
    }
    persistPaths(storageKey, storedPaths(storageKey, organisationId).filter(path => path !== href))
    const open = tabs.filter(tab => tab.href !== href)
    setTabs(open)
    if (href === current.href) window.location.assign(open.at(-1)?.href ?? projectHref)
    else trigger.closest("nav")?.querySelector<HTMLAnchorElement>('[aria-current="page"]')?.focus()
  }

  return <nav className="contract-tabs" aria-label="Open contracts">
    <ul>
      {tabs.map(tab => {
        const label = tab.revision ? `${tab.title}, revision ${tab.revision}` : tab.title
        return <li key={tab.href} data-active={tab.href === current.href}>
          <a href={tab.href} aria-current={tab.href === current.href ? "page" : undefined} aria-label={label} title={label}
            onClick={event => {
              if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
              if (tab.href === current.href) event.preventDefault()
              else if (unsaved) {
                event.preventDefault()
                setBlockedAction("switch")
              }
            }}>
            <span>{tab.title}</span>
            {tab.revision && <small>Revision {tab.revision}</small>}
          </a>
          {tab.href.split("?", 1)[0] !== current.href.split("?", 1)[0] &&
            <a className={buttonVariants({ size: "icon-xs", variant: "ghost" })}
              href={contractComparisonHref(organisationId, current.href, tab.href)} target="_blank" rel="noopener"
              aria-label={`Compare with ${label} in a new tab`} title={`Compare with ${label}`}>
              <Columns2 aria-hidden="true" />
            </a>}
          <Button size="icon-xs" type="button" variant="ghost" aria-label={`Close ${label}`} onClick={event => close(tab.href, event.currentTarget)}>
            <X aria-hidden="true" />
          </Button>
        </li>
      })}
    </ul>
    {unsaved && blockedAction && <p role="status">{blockedAction === "close"
      ? "Save your changes before closing this tab." : "Save your changes before switching tabs."}</p>}
  </nav>
}
