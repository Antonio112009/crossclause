// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useRef, type KeyboardEvent, type PointerEvent } from "react"
import { useTranslations } from "next-intl"

const sizes = {
  library: { minimum: 216, maximum: 380, initial: 264 },
  inspector: { minimum: 256, maximum: 384, initial: 302 },
  outline: { minimum: 190, maximum: 340, initial: 220 },
}
type Panel = keyof typeof sizes
const step = 16

export function storedWidth(panel: Panel, value: string | null = null) {
  const { minimum, maximum, initial } = sizes[panel]
  const width = Number(value)
  return Number.isInteger(width) && width >= minimum && width <= maximum ? width : initial
}

export function PanelWidth({ panel, left, width, panelId, preview, save }: {
  panel: Panel
  left: boolean
  width: number
  panelId: string
  preview: (width: number) => void
  save: (width: number) => void
}) {
  const t = useTranslations("editorInspector")
  const drag = useRef<{ pointerId: number; x: number; width: number } | null>(null)

  const { minimum, maximum, initial } = sizes[panel]
  const label = t(({ library: "resizeLibrary", outline: "resizeOutline", inspector: "resize" } as const)[panel])
  function clampWidth(value: number) {
    return Math.min(maximum, Math.max(minimum, Math.round(value)))
  }
  const direction = left ? -1 : 1

  function pointerWidth(event: PointerEvent<HTMLDivElement>) {
    const origin = drag.current
    return origin?.pointerId === event.pointerId ? clampWidth(origin.width + direction * (origin.x - event.clientX)) : undefined
  }

  function cancel(event: PointerEvent<HTMLDivElement>) {
    const origin = drag.current
    if (origin?.pointerId !== event.pointerId) return
    drag.current = null
    preview(origin.width)
  }

  function resizeByKey(event: KeyboardEvent<HTMLDivElement>) {
    if (drag.current || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    let next: number
    switch (event.key) {
      case "ArrowLeft": next = width + direction * step; break
      case "ArrowRight": next = width - direction * step; break
      case "Home": next = minimum; break
      case "End": next = maximum; break
      case "Enter": next = initial; break
      default: return
    }
    event.preventDefault()
    save(clampWidth(next))
  }

  return <div className={panel === "outline" ? "inspector-resize outline-resize" : "inspector-resize"} role="separator" tabIndex={0} aria-label={label} title={label} onDoubleClick={() => save(initial)}
    aria-orientation="vertical" aria-controls={panelId} aria-valuemin={minimum} aria-valuemax={maximum}
    aria-valuenow={width} aria-valuetext={t("width", { width })} onKeyDown={resizeByKey}
    onPointerDown={event => {
      if (event.button !== 0 || drag.current) return
      event.preventDefault()
      event.currentTarget.focus({ preventScroll: true })
      event.currentTarget.setPointerCapture(event.pointerId)
      drag.current = { pointerId: event.pointerId, x: event.clientX, width }
    }} onPointerMove={event => {
      const next = pointerWidth(event)
      if (next !== undefined) preview(next)
    }} onPointerUp={event => {
      const next = pointerWidth(event)
      if (next === undefined) return
      drag.current = null
      save(next)
    }} onPointerCancel={cancel} onLostPointerCapture={cancel} />
}
