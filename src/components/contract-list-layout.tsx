// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useTranslations } from "next-intl"
import { useEffect, useState, type ReactNode } from "react"
import { LayoutGrid, List } from "lucide-react"
import { Button } from "@/components/ui/button"

type Layout = "list" | "cards"

export function ContractListLayout({ storageKey, children }: {
  storageKey: string
  children: ReactNode
}) {
  const t = useTranslations("project")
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
    <div className="contract-layout-options" role="group" aria-label={t("layout")}>
      <Button type="button" variant="outline" aria-pressed={layout === "list"} onClick={() => changeLayout("list")}>
        <List aria-hidden="true" /> {t("list")}
      </Button>
      <Button type="button" variant="outline" aria-pressed={layout === "cards"} onClick={() => changeLayout("cards")}>
        <LayoutGrid aria-hidden="true" /> {t("cards")}
      </Button>
    </div>
    {children}
  </div>
}
