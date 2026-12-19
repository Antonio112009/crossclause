// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { Brand } from "@/components/brand"
import { PanelWidth, storedWidth } from "@/components/inspector-width"
import { useEffect, useId, useState, type CSSProperties, type ReactNode } from "react"
import { PanelLeft } from "lucide-react"

export function WorkspaceFrame({ language, label, parent, navigation, actions, railKey, children }: {
  language: string
  label: string
  railKey?: string
  parent?: ReactNode
  navigation: ReactNode
  actions: ReactNode
  children: ReactNode
}) {
  const [expanded, setExpanded] = useState(true)
  const id = useId()
  const [width, setWidth] = useState(storedWidth("library"))
  useEffect(() => {
    if (!railKey) return
    try { setWidth(storedWidth("library", localStorage.getItem(railKey))) }
    catch { setWidth(storedWidth("library")) }
  }, [railKey])
  return <div className="workspace-frame" lang={language} data-expanded={expanded} data-library={railKey ? true : undefined}
    style={railKey && expanded ? { "--rail": width + "px" } as CSSProperties : undefined}>
    <header>
      <Brand />
      <button type="button" className="frame-toggle" aria-label={label} title={label}
        aria-controls={id} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        <PanelLeft size={18} aria-hidden="true" />
      </button>
      {parent}
      <div className="frame-account">{actions}</div>
    </header>
    <aside id={id} hidden={!expanded} aria-label={label}>
      {navigation}
      {railKey && expanded && <PanelWidth panel="library" left width={width} panelId={id} preview={setWidth}
        save={next => {
          setWidth(next)
          try { localStorage.setItem(railKey, String(next)) } catch { /* Session only. */ }
        }} />}
    </aside>
    <main>{children}</main>
  </div>
}
