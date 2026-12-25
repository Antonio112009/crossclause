// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useId, useState, type ReactNode } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { ArrowLeft, Bell, ChevronRight, PanelLeft } from "lucide-react"
import { HomeLink } from "@/components/brand"
import { QuickSearch } from "@/components/quick-search"
import { Button, buttonVariants } from "@/components/ui/button"
import { menuCookie } from "@/lib/workspace-menu"

export type MenuSection = {
  href: string
  label: string
  exact?: boolean
  also?: string[]
}

export type MenuGroup = { title?: string; sections: MenuSection[] }

function inside(path: string, href: string) {
  return path === href || path.startsWith(href + "/")
}

export function WorkspaceFrame({ label, language, organisationId, organisation, places, project, back, groups, notifications, actions, hidden, overview, children }: {
  label: string
  language: string
  organisationId: string
  organisation: string
  places: MenuGroup[]
  project?: { name: string; href: string }
  back: { href: string; label: string }
  groups: MenuGroup[]
  notifications?: { href: string; label: string }
  actions: ReactNode
  hidden: boolean
  overview: boolean
  children: ReactNode
}) {
  const id = useId()
  const path = usePathname().toLowerCase()
  const [collapsed, setCollapsed] = useState(hidden)
  const [open, setOpen] = useState(false)

  function current({ href, exact, also = [] }: MenuSection) {
    const target = href.split("?")[0]
    if (path === target) return "page"
    return (!exact && inside(path, target)) || also.some(other => inside(path, other)) ? "true" : undefined
  }

  function collapse() {
    const next = !collapsed
    setCollapsed(next)
    document.cookie = `${menuCookie}=${next ? "hidden" : "shown"}; Path=/workspace; Max-Age=31536000; SameSite=Lax`
  }

  return <div className="identity-shell workspace-shell" lang={language} data-collapsed={collapsed || undefined} data-open={open || undefined}>
    <header className="topbar identity-topbar">
      <Button className="workspace-menu-toggle" data-wide variant="ghost" size="icon" type="button" aria-label={label} title={label}
        aria-controls={id} aria-expanded={!collapsed} onClick={collapse}><PanelLeft aria-hidden="true" /></Button>
      <Button className="workspace-menu-toggle" variant="ghost" size="icon" type="button" aria-label={label} title={label}
        aria-controls={id} aria-expanded={open} onClick={() => setOpen(!open)}><PanelLeft aria-hidden="true" /></Button>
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
    <nav id={id} className="workspace-menu" aria-label={label}>
      <Link className="workspace-menu-link" href={back.href} prefetch={false} onClick={() => setOpen(false)}><ArrowLeft size={16} aria-hidden="true" /> {back.label}</Link>
      {groups.map(group => <div key={group.title ?? ""} className="workspace-menu-group">
        {group.title && <p className="workspace-menu-title">{group.title}</p>}
        <ul>
          {group.sections.map(section => <li key={section.href}>
            <Link className="workspace-menu-link" href={section.href} prefetch={false} aria-current={current(section)}
              onClick={() => setOpen(false)}>{section.label}</Link>
          </li>)}
        </ul>
      </div>)}
    </nav>
    <main className="identity-content identity-content-wide" data-overview={overview || undefined}>{children}</main>
  </div>
}
