// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useRef } from "react"
import { Menu } from "@base-ui/react/menu"
import { Check, ChevronDown, type LucideIcon } from "lucide-react"
import { Button } from "@/components/ui/button"

export type EditorMenuItem = {
  id: string
  label: string
  icon: LucideIcon
  disabled?: boolean
  checked?: boolean
  separated?: boolean
  run: () => void
}

const itemClass = "flex items-center gap-3 rounded-md px-3 py-2 text-sm outline-none data-highlighted:bg-muted data-highlighted:text-primary data-disabled:opacity-50"

export function EditorMenu({ label, icon: Icon, items, className, onOpen }: {
  label: string
  icon: LucideIcon
  items: readonly EditorMenuItem[]
  className: string
  onOpen: () => void
}) {
  const portal = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const chosen = useRef<() => void>(undefined)
  return <div ref={portal} className={"editor-menu " + className}>
    <Menu.Root modal={false} onOpenChange={open => {
      if (!open) return
      chosen.current = undefined
      onOpen()
    }} onOpenChangeComplete={open => {
      // A dialog opened before the menu has closed would lose its focus to the menu trigger.
      const run = open ? undefined : chosen.current
      chosen.current = undefined
      if (!run) return
      // A dialog returns focus to the control that had it when the dialog opened.
      trigger.current?.focus({ preventScroll: true })
      run()
    }}>
      <Menu.Trigger ref={trigger} render={<Button size="sm" variant="ghost" />} aria-label={label} title={label}>
        <Icon aria-hidden="true" /><span>{label}</span><ChevronDown data-icon="inline-end" aria-hidden="true" />
      </Menu.Trigger>
      <Menu.Portal container={portal}>
        <Menu.Positioner align="start" sideOffset={5} collisionPadding={8} className="z-50">
          <Menu.Popup className="min-w-56 rounded-xl border border-border bg-background p-1 text-foreground shadow-lg outline-none"
            onKeyDown={event => { if (event.key === "Escape") event.stopPropagation() }}>
            {items.map(({ id, label, icon: ItemIcon, disabled, checked, separated, run }) => <div key={id} role="none">
              {separated && <Menu.Separator className="my-1 border-t border-border" />}
              {checked === undefined
                ? <Menu.Item className={itemClass} disabled={disabled} onClick={() => { chosen.current = run }}>
                  <ItemIcon size={16} aria-hidden="true" />{label}
                </Menu.Item>
                : <Menu.CheckboxItem className={itemClass} disabled={disabled} checked={checked} closeOnClick
                  onCheckedChange={() => { chosen.current = run }}>
                  <ItemIcon size={16} aria-hidden="true" />{label}
                  <Menu.CheckboxItemIndicator className="ml-auto"><Check size={14} aria-hidden="true" /></Menu.CheckboxItemIndicator>
                </Menu.CheckboxItem>}
            </div>)}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  </div>
}
