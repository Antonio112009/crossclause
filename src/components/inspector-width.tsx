// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useRef, type KeyboardEvent, type PointerEvent } from "react"
import { useTranslations } from "next-intl"

const minimum = 256
const maximum = 384
const step = 16
export const defaultInspectorWidth = 302

function clampWidth(width: number) {
  return Math.min(maximum, Math.max(minimum, Math.round(width)))
}

export function storedInspectorWidth(value: string | null) {
  if (value === null) return defaultInspectorWidth
  const width = Number(value)
  return Number.isInteger(width) && width >= minimum && width <= maximum ? width : defaultInspectorWidth
}

export function InspectorWidth({ width, panelId, preview, save }: {
  width: number
  panelId: string
  preview: (width: number) => void
  save: (width: number) => void
}) {
  const t = useTranslations("editorInspector")
  const drag = useRef<{ pointerId: number; x: number; width: number } | null>(null)

  function pointerWidth(event: PointerEvent<HTMLDivElement>) {
    const origin = drag.current
    return origin?.pointerId === event.pointerId ? clampWidth(origin.width + origin.x - event.clientX) : undefined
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
      case "ArrowLeft": next = width + step; break
      case "ArrowRight": next = width - step; break
      case "Home": next = minimum; break
      case "End": next = maximum; break
      case "Enter": next = defaultInspectorWidth; break
      default: return
    }
    event.preventDefault()
    save(clampWidth(next))
  }

  return <div className="inspector-resize" role="separator" tabIndex={0} aria-label={t("resize")}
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
