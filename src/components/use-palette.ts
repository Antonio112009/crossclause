// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useEffectEvent, useRef, useState, type KeyboardEvent } from "react"

/** Shared behaviour of the command palettes: the shortcut on either keyboard layout, focus and the arrow keys. */
export function usePalette({ opened, shortcut: bound = true }: { opened?: () => void; shortcut?: boolean } = {}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState("")

  function show() {
    setQuery("")
    dialog.current?.showModal()
    search.current?.focus()
    opened?.()
  }

  function close() {
    dialog.current?.close()
  }

  const shortcut = useEffectEvent((event: globalThis.KeyboardEvent) => {
    const key = event.key.toLowerCase()
    const matchesShortcut = key === "k" || key === "л" || event.code === "KeyK"
    if (event.defaultPrevented || event.isComposing || event.repeat || event.shiftKey || event.altKey ||
      (!event.metaKey && !event.ctrlKey) || !matchesShortcut || document.querySelector("dialog:modal")) return
    event.preventDefault()
    show()
  })

  useEffect(() => {
    if (!bound) return
    const listener = (event: globalThis.KeyboardEvent) => shortcut(event)
    window.addEventListener("keydown", listener)
    return () => window.removeEventListener("keydown", listener)
  }, [bound])

  function navigate(event: KeyboardEvent<HTMLDialogElement>) {
    if (event.key === "Escape") {
      event.stopPropagation()
      if (!event.nativeEvent.isComposing) {
        event.preventDefault()
        close()
      }
      return
    }
    if (event.nativeEvent.isComposing || event.shiftKey || event.altKey || event.metaKey || event.ctrlKey) return
    const results = Array.from(event.currentTarget.querySelectorAll<HTMLElement>("[data-command-result]:not(:disabled)"))
    const focused = results.indexOf(document.activeElement as HTMLElement)
    if (event.target === search.current && event.key === "Enter" && results[0]) {
      event.preventDefault()
      results[0].click()
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (event.target !== search.current && focused < 0) return
      const step = event.key === "ArrowDown" ? 1 : -1
      const next = focused === -1 && step === -1 ? results.at(-1) : results[focused + step]
      if (!next && focused === -1) return
      event.preventDefault()
      const destination = next ?? search.current
      destination?.focus()
    }
  }

  return { dialog, search, query, setQuery, show, close, navigate }
}
