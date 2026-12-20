// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useRef, type RefObject } from "react"
import { Menu } from "@base-ui/react/menu"
import { Check, ChevronDown } from "lucide-react"
import { useTranslations } from "next-intl"
import { Button } from "@/components/ui/button"

const views = ["write", "read", "structure"] as const
export type ContractView = typeof views[number]

export function ContractViewMenu({ view, canWrite, ready, darkSheet, changeView, changeSheet, container }: {
  view: ContractView
  canWrite: boolean
  ready: boolean
  darkSheet: boolean
  changeView: (view: ContractView) => void
  changeSheet: (dark: boolean) => void
  container: RefObject<HTMLDivElement | null>
}) {
  const t = useTranslations("editorView")
  const focusEditor = useRef(false)
  return <Menu.Root modal={false} onOpenChange={open => { if (open) focusEditor.current = false }}>
    <Menu.Trigger render={<Button className="contract-view-trigger" size="sm" variant="outline" />} disabled={!ready}>
      {t("current", { view: t(view) })}<ChevronDown data-icon="inline-end" aria-hidden="true" />
    </Menu.Trigger>
    <Menu.Portal container={container}>
      <Menu.Positioner align="start" sideOffset={5}>
        <Menu.Popup className="contract-view-menu" finalFocus={() => !focusEditor.current}
          onKeyDown={event => { if (event.key === "Escape") event.stopPropagation() }}>
          <Menu.RadioGroup value={view} onValueChange={(next: ContractView) => {
            focusEditor.current = next === "write"
            changeView(next)
          }} aria-label={t("documentView")}>
            {views.filter(mode => canWrite || mode !== "write").map(mode =>
              <Menu.RadioItem key={mode} value={mode} closeOnClick>
                {t(mode)}<Menu.RadioItemIndicator><Check size={14} aria-hidden="true" /></Menu.RadioItemIndicator>
              </Menu.RadioItem>)}
          </Menu.RadioGroup>
          <Menu.Separator />
          <Menu.Group>
            <Menu.CheckboxItem checked={darkSheet} onCheckedChange={changeSheet} disabled={view === "structure"} closeOnClick>
              {t("darkSheet")}<Menu.CheckboxItemIndicator><Check size={14} aria-hidden="true" /></Menu.CheckboxItemIndicator>
            </Menu.CheckboxItem>
          </Menu.Group>
        </Menu.Popup>
      </Menu.Positioner>
    </Menu.Portal>
  </Menu.Root>
}
