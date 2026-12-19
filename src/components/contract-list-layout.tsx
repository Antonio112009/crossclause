// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useEffect, useState, type ReactNode } from "react"
import { LayoutGrid, List } from "lucide-react"
import { Button } from "@/components/ui/button"

type Layout = "list" | "cards"

export function ContractListLayout({ storageKey, children, filters, labels = { group: "Contract layout", list: "List", cards: "Cards" } }: {
  storageKey: string
  children: ReactNode
  filters?: ReactNode
  labels?: { group: string; list: string; cards: string }
}) {
  const [layout, setLayout] = useState<Layout>("list")
  useEffect(() => {
    try {
      setLayout(localStorage.getItem(storageKey) === "cards" ? "cards" : "list")
    } catch {
      setLayout("list")
    }
  }, [storageKey])

  function changeLayout(next: Layout) {
    setLayout(next)
    try { localStorage.setItem(storageKey, next) } catch { /* The current page still uses the selected layout. */ }
  }

  return <div className="contract-list-layout" data-layout={layout}>
    <div className="contract-layout-toolbar">
      {filters}
      <div className="contract-layout-options" role="group" aria-label={labels.group}>
        <Button type="button" variant="outline" aria-pressed={layout === "list"} onClick={() => changeLayout("list")}>
          <List aria-hidden="true" /> {labels.list}
        </Button>
        <Button type="button" variant="outline" aria-pressed={layout === "cards"} onClick={() => changeLayout("cards")}>
          <LayoutGrid aria-hidden="true" /> {labels.cards}
        </Button>
      </div>
    </div>
    {children}
  </div>
}
