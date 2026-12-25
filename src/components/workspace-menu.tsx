// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useId, useState, type ComponentProps, type ReactNode } from "react"
import Link from "next/link"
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

export function WorkspaceFrame({ label, language, organisationId, organisation, places, project, back, groups, notifications, actions, hidden, overview, strip, children }: WorkspaceMenuContent & {
  language: string
  organisationId: string
  organisation: string
  places: MenuGroup[]
  project?: { name: string; href: string }
  notifications?: { href: string; label: string }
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
        {notifications && <Link className={buttonVariants({ variant: "ghost", size: "icon" })} href={notifications.href} prefetch={false}
          aria-label={notifications.label} title={notifications.label}><Bell aria-hidden="true" /></Link>}
        {actions}
      </div>
    </header>
    <WorkspaceMenu label={label} back={back} groups={groups} menu={menu} />
    {strip}
    <main className="identity-content identity-content-wide" data-overview={overview || undefined}>{children}</main>
  </div>
}
