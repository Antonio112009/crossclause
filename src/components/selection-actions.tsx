// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react"
import { useEditorState, type Editor } from "@tiptap/react"
import { Check, MessageSquare, MessageSquarePlus, Quote } from "lucide-react"
import { useTranslations } from "next-intl"
import { Button } from "./ui/button"
import { selectedPassage, type QuoteProblem, type SheetQuote } from "./chat-quotes"

type Props = {
  editor: Editor
  canvas: RefObject<HTMLDivElement | null>
  revision: number
  saved: boolean
  pending: boolean
  covered: boolean
  request: (next?: SheetQuote) => void
}

export function SelectionActions(props: Props) {
  const { editor, revision, covered, pending } = props
  const t = useTranslations("documentChat")
  const selection = useEditorState({ editor, selector: ({ editor }) => {
    const { from, to } = editor.state.selection
    return from !== to && selectedPassage(editor) ? { from, to } : null
  } })
  // An editor may move the caret while the first conversation loads.
  const [notice, setNotice] = useState<{ message: QuoteProblem | "quoteAdded"; selection: typeof selection }>()
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(undefined), 4500)
    return () => clearTimeout(timer)
  }, [notice])
  if (covered) return null
  const status = !selection && pending ? "loading" : notice?.selection !== selection ? notice?.message : undefined
  return <>
    {status && <span className="selection-feedback" role="status">{t(status)}</span>}
    {selection && <PassageActions key={[revision, selection.from, selection.to].join(":")} {...props} {...selection}
      notice={notice?.selection === selection ? notice.message : undefined}
      report={problem => setNotice({ message: problem ?? "quoteAdded", selection })} />}
  </>
}

function PassageActions({ editor, canvas, revision, saved, pending, request, from, to, notice, report }: Props & {
  from: number; to: number; notice?: QuoteProblem | "quoteAdded"; report: SheetQuote["report"]
}) {
  const t = useTranslations("documentChat")
  const panel = useRef<HTMLDivElement>(null)
  const [dismissed, setDismissed] = useState(false)

  useLayoutEffect(() => {
    const container = canvas.current
    const bar = panel.current
    if (!container || !bar || dismissed) return
    function position() {
      if (!container || !bar || editor.isDestroyed) return
      const selection = editor.state.selection
      if (selection.from !== from || selection.to !== to) return
      const rect = container.getBoundingClientRect()
      const start = editor.view.coordsAtPos(from)
      const end = editor.view.coordsAtPos(to, -1)
      const tail = editor.view.coordsAtPos(selection.$to.end(), -1)
      bar.style.maxWidth = Math.max(0, container.clientWidth - 12) + "px"
      // Prefer unused space at the end of a short paragraph over its heading.
      const right = rect.left + container.clientWidth - bar.offsetWidth - 6
      const beside = Math.abs(tail.top - start.top) < 4 && tail.right >= end.right && tail.right + 14 <= right
      const x = beside ? tail.right + 14 : Math.min(start.left, right)
      const above = start.top - bar.offsetHeight - 6
      const y = beside ? (start.top + end.bottom - bar.offsetHeight) / 2 : above >= rect.top ? above : end.bottom + 6
      bar.style.left = Math.max(rect.left + 6, x) + "px"
      bar.style.top = Math.max(rect.top, Math.min(rect.bottom - bar.offsetHeight - 6, y)) + "px"
      bar.style.visibility = end.bottom < rect.top || start.top > rect.bottom ? "hidden" : ""
    }
    position()
    const observer = new ResizeObserver(position)
    observer.observe(container)
    observer.observe(bar)
    observer.observe(editor.view.dom)
    container.addEventListener("scroll", position)
    window.addEventListener("resize", position)
    return () => {
      observer.disconnect()
      container.removeEventListener("scroll", position)
      window.removeEventListener("resize", position)
    }
  }, [canvas, editor, dismissed, from, to])

  function dismiss() {
    if (pending) request()
    setDismissed(true)
    editor.view.focus()
  }
  useLayoutEffect(() => {
    const sheet = editor.view.dom
    function key(event: KeyboardEvent) {
      if (event.isComposing) return
      if (event.altKey && event.key === "F10") {
        event.preventDefault()
        panel.current?.querySelector("button")?.focus({ preventScroll: true })
      } else if (event.key === "Escape" && !dismissed) {
        event.preventDefault()
        event.stopPropagation()
        dismiss()
      }
    }
    sheet.addEventListener("keydown", key, true)
    return () => sheet.removeEventListener("keydown", key, true)
  })

  function attach(action: SheetQuote["action"]) {
    const passage = selectedPassage(editor)
    if (!passage || pending || !saved || editor.state.selection.from !== from || editor.state.selection.to !== to) return
    editor.view.focus()
    request({ ...passage, revision, action, report })
  }

  if (dismissed) return null
  const message = !saved ? "quoteUnsaved" : pending ? "loading" : notice
  return <div ref={panel} className="selection-actions" role="group" aria-label={t("selectionActions")}
    aria-keyshortcuts="Alt+F10" onMouseDown={event => event.preventDefault()}
    onKeyDown={event => {
      if (event.key !== "Escape") return
      event.preventDefault()
      event.stopPropagation()
      dismiss()
    }}>
    <Button type="button" variant="ghost" size="sm" disabled={!saved || pending}
      aria-label={t("quoteInChat")} onClick={() => attach("quote")}>
      {message === "quoteAdded" ? <><Check aria-hidden="true" /><span role="status">{t(message)}</span></> :
        <><Quote aria-hidden="true" />{t("quoteInChat")}</>}
    </Button>
    <Button type="button" size="sm" disabled={!saved || pending} onClick={() => attach("ask")} aria-label={t("askSelection")}>
      <MessageSquare aria-hidden="true" />{t("askShort")}
    </Button>
    <Button type="button" variant="ghost" size="icon-sm" disabled={!saved || pending}
      title={t("startSelection")} aria-label={t("startSelection")} onClick={() => attach("start")}>
      <MessageSquarePlus aria-hidden="true" />
    </Button>
    {message && message !== "quoteAdded" && <span role="status">{t(message)}</span>}
  </div>
}
