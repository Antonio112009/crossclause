// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useId, useRef, useState, type KeyboardEvent } from "react"
import { Popover } from "@base-ui/react/popover"
import { Search, SlidersHorizontal, X, type LucideIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { chatToolNames } from "@/lib/chat-intent"
import "./chat-tools.css"

export type ChatAction = {
  id: string
  group: string
  label: string
  description: string
  keywords?: string
  icon: LucideIcon
  disabled?: boolean
  hint?: string
  run: () => void
}

function normalise(text: string) {
  return text.toLowerCase().replaceAll("ё", "е").trim()
}

export function ChatTools({ actions, label, placeholder, empty, close, disabled }: {
  actions: ChatAction[]
  label: string
  placeholder: string
  empty: string
  close: string
  disabled: boolean
}) {
  const popup = useRef<Popover.Root.Actions>(null)
  const search = useRef<HTMLInputElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const id = useId()
  const [host, setHost] = useState<HTMLElement>()
  const [query, setQuery] = useState("")
  const words = normalise(query).split(/\s+/)
  const matches = actions.filter(action => {
    const text = normalise([action.label, action.description, chatToolNames(action.id), action.keywords, action.group].join(" "))
    return words.every(word => text.includes(word))
  })
  const groups = Map.groupBy(matches, action => action.group)
  const first = matches.find(action => !action.disabled)

  function navigate(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.stopPropagation()
      if (!event.nativeEvent.isComposing) {
        event.preventDefault()
        popup.current?.close()
      }
      return
    }
    if (event.nativeEvent.isComposing || event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return
    const fromSearch = event.target === search.current
    const items = [...(menu.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:enabled') ?? [])]
    const current = items.indexOf(event.target as HTMLButtonElement)
    if (fromSearch && event.key === "Enter") {
      event.preventDefault()
      items[0]?.click()
      return
    }
    let target
    if (event.key === "ArrowDown") target = items[current + 1] ?? search.current
    else if (event.key === "ArrowUp") target = current === -1 ? items.at(-1) : items[current - 1] ?? search.current
    else if (current >= 0 && event.key === "Home") target = items[0]
    else if (current >= 0 && event.key === "End") target = items.at(-1)
    if (target) {
      event.preventDefault()
      target.focus()
    }
  }

  return <Popover.Root actionsRef={popup} onOpenChange={(open, details) => {
    if (open) {
      // Keep focus, colour tokens and collision bounds inside the current editor.
      setHost(details.trigger?.closest<HTMLElement>(".document-chat") ?? undefined)
      setQuery("")
    }
  }}>
    <Popover.Trigger disabled={disabled} render={<Button type="button" variant="ghost" size="sm" />}>
      <SlidersHorizontal data-icon="inline-start" aria-hidden="true" />
      <span>{label}</span>
    </Popover.Trigger>
    <Popover.Portal container={host}>
      <Popover.Positioner side="top" align="start" sideOffset={6} collisionPadding={6} collisionBoundary={host}>
        <Popover.Popup className="chat-tool-menu" aria-label={label} onKeyDown={navigate}>
          <div className="chat-tool-search">
            <Search size={16} aria-hidden="true" />
            <input ref={search} type="search" aria-label={placeholder} placeholder={placeholder} aria-controls={id}
              autoComplete="off" spellCheck={false} value={query} onChange={event => {
                setQuery(event.currentTarget.value)
                if (menu.current) menu.current.scrollTop = 0
              }} />
            <Popover.Close aria-label={close} render={<Button type="button" size="icon-sm" variant="ghost" />}>
              <X aria-hidden="true" />
            </Popover.Close>
          </div>
          <div ref={menu} id={id} role="menu" aria-label={label}>
            {[...groups].map(([group, entries]) => <div key={group} role="group" aria-label={group}>
              <div aria-hidden="true" className="chat-tool-heading">{group}</div>
              {entries.map(({ id: key, icon: Icon, label, description, hint, disabled: unavailable, run }) =>
                <button key={key} type="button" role="menuitem" aria-label={label} aria-describedby={id + key}
                  tabIndex={key === first?.id ? 0 : -1} disabled={unavailable || disabled}
                  onClick={() => { popup.current?.close(); run() }}>
                  <Icon size={17} aria-hidden="true" />
                  <span>{label}<small id={id + key}>{unavailable && hint ? hint : description}</small></span>
                </button>)}
            </div>)}
          </div>
          {!groups.size && <p role="status">{empty}</p>}
        </Popover.Popup>
      </Popover.Positioner>
    </Popover.Portal>
  </Popover.Root>
}
