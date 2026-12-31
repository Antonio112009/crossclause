// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useEffect, useId, useState, type ComponentProps, type ReactNode } from "react"
import Link from "next/link"
import { useTranslations } from "next-intl"
import { usePathname } from "next/navigation"
import { ArrowLeft, Bell, ChevronRight, PanelLeft } from "lucide-react"
import { HomeLink } from "@/components/brand"
import { QuickSearch } from "@/components/quick-search"
import { Button, buttonVariants } from "@/components/ui/button"
import { menuCookie, type MenuGroup, type MenuSection, type WorkspaceMenuContent } from "@/lib/workspace-menu"

function inside(path: string, href: string) {
  return path === href || path.startsWith(href + "/")
}

/** Wide screens keep the menu beside the page and remember the choice. Narrow ones open it for one visit. */
export function useWorkspaceMenu(hidden: boolean, cookie: string) {
  const id = useId()
  const [collapsed, setCollapsed] = useState(hidden)
  const [open, setOpen] = useState(false)

  function collapse() {
    const next = !collapsed
    setCollapsed(next)
    document.cookie = `${cookie}=${next ? "hidden" : "shown"}; Path=/workspace; Max-Age=31536000; SameSite=Lax`
  }

  return { id, collapsed, collapse, open, setOpen }
}

type MenuState = ReturnType<typeof useWorkspaceMenu>

export function WorkspaceMenuToggle({ label, menu: { id, collapsed, collapse, open, setOpen } }: { label: string; menu: MenuState }) {
  const shared = { variant: "ghost", size: "icon", type: "button", "aria-label": label, title: label, "aria-controls": id } as const
  return <>
    <Button {...shared} className="workspace-menu-toggle" data-wide aria-expanded={!collapsed} onClick={collapse}><PanelLeft aria-hidden="true" /></Button>
    <Button {...shared} className="workspace-menu-toggle" aria-expanded={open} onClick={() => setOpen(!open)}><PanelLeft aria-hidden="true" /></Button>
  </>
}

// A full page load lets the browser ask about unsaved text.
function PageLink(props: ComponentProps<"a">) {
  return <a {...props} />
}

function MenuLink(props: ComponentProps<"a"> & { href: string }) {
  return <Link {...props} prefetch={false} />
}

export function WorkspaceMenu({ label, back, groups, menu: { id, setOpen }, reload = false }: WorkspaceMenuContent & { menu: MenuState; reload?: boolean }) {
  const path = usePathname().toLowerCase()
  const Anchor = reload ? PageLink : MenuLink

  function current({ href, exact, also = [] }: MenuSection) {
    const target = href.split("?")[0]
    if (path === target) return "page"
    return (!exact && inside(path, target)) || also.some(other => inside(path, other)) ? "true" : undefined
  }

  return <nav id={id} className="workspace-menu" aria-label={label}>
    <Anchor className="workspace-menu-link" href={back.href} onClick={() => setOpen(false)}><ArrowLeft size={16} aria-hidden="true" /> {back.label}</Anchor>
    {groups.map(group => <div key={group.title ?? ""} className="workspace-menu-group">
      {group.title && <p className="workspace-menu-title">{group.title}</p>}
      <ul>
        {group.sections.map(section => <li key={section.href}>
          <Anchor className="workspace-menu-link" href={section.href} aria-current={current(section)}
            onClick={() => setOpen(false)}>{section.label}</Anchor>
        </li>)}
      </ul>
    </div>)}
  </nav>
}

export function AgentAlerts({ organisation, actor, editor }: { organisation: string; actor: string; editor?: boolean }) {
  const t = useTranslations("taskCentre")
  const [count, setCount] = useState(0)
  useEffect(() => {
    let controller: AbortController | undefined
    async function refresh() {
      if (document.hidden) {
        controller?.abort()
        setCount(0)
        return
      }
      if (controller && !controller.signal.aborted) return
      const request = controller = new AbortController()
      try {
        const response = await fetch(`/workspace/${organisation}/tasks/refresh`, {
          method: "POST", headers: { "x-crossclause-actor": actor, "x-crossclause-view": "alerts" },
          cache: "no-store", signal: AbortSignal.any([request.signal, AbortSignal.timeout(8000)]),
        })
        const count = response.ok ? (await response.json()).alerts : 0
        if (!request.signal.aborted) setCount(Number.isSafeInteger(count) ? count : 0)
      } catch {
        if (!request.signal.aborted) setCount(0)
      } finally {
        if (controller === request) controller = undefined
      }
    }
    void refresh()
    const timer = window.setInterval(refresh, 15_000)
    document.addEventListener("visibilitychange", refresh)
    window.addEventListener("focus", refresh)
    return () => {
      controller?.abort()
      window.clearInterval(timer)
      window.removeEventListener("focus", refresh)
      document.removeEventListener("visibilitychange", refresh)
    }
  }, [organisation, actor])
  if (!count) return null
  const badge = <span role="status" data-agent-alerts="" title={t("alerts", { count })}
    className="absolute -top-0.5 -right-0.5 min-w-4 rounded-full bg-primary px-1 text-center text-[11px] leading-4 text-primary-foreground">
    <span aria-hidden="true">{count > 99 ? "99+" : count}</span><span className="sr-only">{t("alerts", { count })}</span>
  </span>
  if (!editor) return badge
  return <a className={buttonVariants({ variant: "ghost", size: "icon", className: "relative" })}
    href={`/workspace/${organisation}/notifications?priority=attention&view=unread`}
    target="_blank" rel="noopener noreferrer" title={t("alerts", { count })}>
    <Bell aria-hidden="true" />{badge}
  </a>
}

export function WorkspaceFrame({ label, language, organisationId, organisation, places, project, back, groups, notifications, actions, hidden, overview, strip, children }: WorkspaceMenuContent & {
  language: string
  organisationId: string
  organisation: string
  places: MenuGroup[]
  project?: { name: string; href: string }
  notifications?: { href: string; label: string; actor?: string }
  actions: ReactNode
  hidden: boolean
  overview: boolean
  strip?: ReactNode
  children: ReactNode
}) {
  const menu = useWorkspaceMenu(hidden, menuCookie)

  return <div className="identity-shell workspace-shell" lang={language} data-collapsed={menu.collapsed || undefined}
    data-open={menu.open || undefined} data-strip={strip ? true : undefined}>
    <header className="topbar identity-topbar">
      <WorkspaceMenuToggle label={label} menu={menu} />
      <HomeLink />
      <p className="workspace-path">
        <Link href={`/workspace/${organisationId}`} prefetch={false}>{organisation}</Link>
        {project && <><ChevronRight aria-hidden="true" /><Link href={project.href} prefetch={false}>{project.name}</Link></>}
      </p>
      <div className="header-end">
        <QuickSearch organisationId={organisationId} places={places} />
        {notifications && <Link className={buttonVariants({ variant: "ghost", size: "icon", className: "relative" })} href={notifications.href} prefetch={false}
          aria-label={notifications.label} title={notifications.label}><Bell aria-hidden="true" />
          {notifications.actor && <AgentAlerts key={organisationId + notifications.actor} organisation={organisationId} actor={notifications.actor} />}
        </Link>}
        {actions}
      </div>
    </header>
    <WorkspaceMenu label={label} back={back} groups={groups} menu={menu} />
    {strip}
    <main className="identity-content identity-content-wide" data-overview={overview || undefined}>{children}</main>
  </div>
}
