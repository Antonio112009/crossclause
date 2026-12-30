// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react"
import { useTranslations } from "next-intl"

const ordinary = { minimum: 256, maximum: 384, reset: 302 }
const focused = { minimum: 302, maximum: 520, reset: 416 }
const step = 16

function storedWidth(key: string, { minimum, maximum, reset }: typeof ordinary) {
  try {
    const width = Number(localStorage.getItem(key))
    if (Number.isInteger(width) && width >= minimum && width <= maximum) return width
  } catch {
    // Both layouts remain adjustable without browser storage.
  }
  return reset
}

export function useInspectorWidth(inspectorKey: string, chatFocus: boolean, chatting: boolean) {
  const [normalWidth, setNormalWidth] = useState(ordinary.reset)
  const [chatWidth, setChatWidth] = useState(focused.reset)
  const [chatLimit, setChatLimit] = useState(focused.maximum)
  const [previewWidth, preview] = useState<number>()
  const normalReset = chatting ? 360 : ordinary.reset
  const normalKey = inspectorKey + ":width"
  const chatKey = inspectorKey + ":chat-width"

  useEffect(() => {
    setNormalWidth(storedWidth(normalKey, { ...ordinary, reset: normalReset }))
    setChatWidth(storedWidth(chatKey, focused))
  }, [normalKey, chatKey, normalReset])

  useEffect(() => {
    // Know the limit before the layout switch measures the caret. Never persist a viewport clamp.
    function syncLimit() {
      setChatLimit(Math.max(focused.minimum, Math.min(focused.maximum, window.innerWidth - 620)))
    }
    syncLimit()
    window.addEventListener("resize", syncLimit)
    return () => window.removeEventListener("resize", syncLimit)
  }, [])

  function save(width: number) {
    preview(undefined)
    if (chatFocus) setChatWidth(width)
    else setNormalWidth(width)
    try {
      localStorage.setItem(chatFocus ? chatKey : normalKey, String(width))
    } catch {
      // Keep the choice for this session.
    }
  }

  const limits = chatFocus ? { ...focused, maximum: chatLimit } : ordinary
  const width = Math.min(limits.maximum, Math.max(limits.minimum, previewWidth ?? (chatFocus ? chatWidth : normalWidth)))
  return { ...limits, width, preview, save }
}

export function InspectorWidth({ width, panelId, preview, save, minimum, maximum, reset }:
  ReturnType<typeof useInspectorWidth> & { panelId: string }) {
  const t = useTranslations("editorInspector")
  const drag = useRef<{ pointerId: number; x: number; width: number } | null>(null)

  useEffect(() => () => {
    if (drag.current) preview(undefined)
  }, [preview])

  function clampWidth(width: number) {
    return Math.min(maximum, Math.max(minimum, Math.round(width)))
  }

  function pointerWidth(event: PointerEvent<HTMLDivElement>) {
    const origin = drag.current
    return origin?.pointerId === event.pointerId ? clampWidth(origin.width + origin.x - event.clientX) : undefined
  }

  function cancel(event: PointerEvent<HTMLDivElement>) {
    const origin = drag.current
    if (origin?.pointerId !== event.pointerId) return
    drag.current = null
    preview(undefined)
  }

  function resizeByKey(event: KeyboardEvent<HTMLDivElement>) {
    if (drag.current || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    let next: number
    switch (event.key) {
      case "ArrowLeft": next = width + step; break
      case "ArrowRight": next = width - step; break
      case "Home": next = minimum; break
      case "End": next = maximum; break
      case "Enter": next = reset; break
      default: return
    }
    event.preventDefault()
    save(clampWidth(next))
  }

  return <div className="inspector-resize" role="separator" tabIndex={0} aria-label={t("resize")}
    title={t("resizeHelp")} onDoubleClick={() => save(clampWidth(reset))}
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
      const dragStart = drag.current?.width
      drag.current = null
      if (next === dragStart) preview(undefined)
      else save(next)
    }} onPointerCancel={cancel} onLostPointerCapture={cancel} />
}
