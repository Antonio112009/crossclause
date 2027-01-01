// SPDX-License-Identifier: AGPL-3.0-only
import type { KeyboardEvent, RefObject } from "react"

// Keep navigation inside the active list. Held Enter must never confirm
// an attachment just because the previous keystroke opened its preview.
export function navigatePicker(event: KeyboardEvent, search: RefObject<HTMLInputElement | null>,
  results: RefObject<HTMLDivElement | null>, close: RefObject<HTMLButtonElement | null>) {
  if (event.nativeEvent.isComposing) return
  if (event.key === "Enter" && event.repeat) {
    event.preventDefault()
    return
  }
  if (event.key === "Escape") {
    event.preventDefault()
    event.stopPropagation()
    close.current?.click()
    return
  }
  if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return
  if (event.target !== search.current && !results.current?.contains(event.target as Node)) return
  const items = [...(results.current?.querySelectorAll<HTMLButtonElement>("button") ?? [])]
  const index = items.indexOf(event.target as HTMLButtonElement)
  if (event.key === "Enter" && event.target === search.current) {
    event.preventDefault()
    items[0]?.click()
  } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    event.preventDefault()
    const next = event.key === "ArrowDown" ? items[index + 1] : index === -1 ? items.at(-1) : items[index - 1]
    if (next) next.focus()
    else search.current?.focus()
  }
}
