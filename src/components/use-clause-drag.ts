// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useRef, type PointerEvent } from "react"
import type { Editor } from "@tiptap/react"
import { clauseOutline } from "@/lib/clause-hierarchy"
import { placeClauseBranch } from "@/lib/clause-move"
import { draftFromEditor, isClauseId, type ClauseId, type OrderedDraft } from "@/lib/contract"

function row(target: EventTarget | null, root: Element) {
  const element = target instanceof Element && target.closest<HTMLElement>("[data-move-clause], .editor-document [data-clause-title]")
  if (!element || !root.contains(element)) return
  const id = element.dataset.moveClause ?? element.parentElement?.dataset.clause
  if (isClauseId(id)) return { id, element }
}

export function useClauseDrag(editor: Editor | null, editable: boolean,
  request: (id: ClauseId, original: OrderedDraft, proposed: OrderedDraft) => void) {
  const dragging = useRef<{
    id: ClauseId; doc: Editor["state"]["doc"]; original?: OrderedDraft
    pointer: number; x: number; y: number; started: boolean; handle: HTMLElement
  } | null>(null)
  const marker = useRef<HTMLElement | null>(null)

  function clearMarker() {
    if (marker.current) {
      delete marker.current.dataset.dropSide
      delete marker.current.dataset.dropNumber
      marker.current = null
    }
  }

  function end() {
    clearMarker()
    const source = dragging.current
    dragging.current = null
    if (source?.handle.hasPointerCapture(source.pointer)) source.handle.releasePointerCapture(source.pointer)
  }

  useEffect(() => {
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape" && dragging.current) {
        event.stopPropagation()
        end()
      }
    }
    window.addEventListener("keydown", escape, true)
    window.addEventListener("blur", end)
    return () => {
      end()
      window.removeEventListener("keydown", escape, true)
      window.removeEventListener("blur", end)
    }
  }, [editor, editable])

  function destination(event: PointerEvent) {
    const source = dragging.current
    if (!source || source.pointer !== event.pointerId || !editable || source.doc !== editor?.state.doc) return
    const anchor = row(document.elementFromPoint(event.clientX, event.clientY), event.currentTarget)
    if (!anchor) return
    const { top, height } = anchor.element.getBoundingClientRect()
    const side = event.clientY < top + height / 2 ? "before" : "after"
    const original = source.original ??= draftFromEditor(source.doc)
    const proposed = placeClauseBranch(original, source.id, anchor.id, side)
    if (proposed) return { source, original, proposed, side, element: anchor.element }
  }

  return {
    onPointerDownCapture(event: PointerEvent) {
      if (!editor || !editable || event.button !== 0 || !event.isPrimary) return
      const start = row(event.target, event.currentTarget)
      if (!start) return
      dragging.current = { id: start.id, doc: editor.state.doc,
        pointer: event.pointerId, x: event.clientX, y: event.clientY, started: false, handle: start.element }
      start.element.setPointerCapture(event.pointerId)
      if (start.element.hasAttribute("data-clause-title")) event.preventDefault()
    },
    onPointerMoveCapture(event: PointerEvent) {
      const source = dragging.current
      if (!source || source.pointer !== event.pointerId) return
      if (!source.started && Math.hypot(event.clientX - source.x, event.clientY - source.y) < 6) return
      source.started = true
      const drop = destination(event)
      clearMarker()
      if (!drop) return
      marker.current = drop.element
      drop.element.dataset.dropSide = drop.side
      drop.element.dataset.dropNumber = String(clauseOutline(drop.proposed).get(drop.source.id)?.number)
    },
    onPointerCancelCapture: end,
    onLostPointerCapture: end,
    onPointerUpCapture(event: PointerEvent) {
      const source = dragging.current
      if (!source || source.pointer !== event.pointerId) return
      const drop = source.started && destination(event)
      end()
      if (source.started) {
        const suppress = (click: MouseEvent) => { click.preventDefault(); click.stopPropagation() }
        window.addEventListener("click", suppress, { capture: true, once: true })
        setTimeout(() => window.removeEventListener("click", suppress, true), 0)
      }
      if (drop) request(drop.source.id, drop.original, drop.proposed)
    },
  }
}
