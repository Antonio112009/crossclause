// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useEffect, useRef, useState } from "react"
import { fetchClientPdf } from "@/lib/client-pdf-request"

type Pages = { status: "idle" | "loading" | "failed" | "unsupported" } | { status: "ready"; url: string }

export function usePdfPages() {
  const [pages, setPages] = useState<Pages>({ status: "idle" })
  const pending = useRef<AbortController>(null)
  const loadedUrl = useRef<string>(null)

  function discard() {
    pending.current?.abort()
    pending.current = null
    if (loadedUrl.current) URL.revokeObjectURL(loadedUrl.current)
    loadedUrl.current = null
  }

  useEffect(() => discard, [])

  function clear() {
    discard()
    setPages({ status: "idle" })
  }

  async function toggle(href: string, method: "GET" | "POST" = "GET") {
    if (loadedUrl.current) {
      clear()
      return
    }
    if (pending.current) return
    if (!navigator.pdfViewerEnabled) {
      setPages({ status: "unsupported" })
      return
    }
    const request = new AbortController()
    pending.current = request
    setPages({ status: "loading" })
    try {
      const pdf = await fetchClientPdf(href, request.signal, method)
      if (request.signal.aborted) return
      const url = URL.createObjectURL(pdf)
      loadedUrl.current = url
      setPages({ status: "ready", url })
    } catch {
      if (!request.signal.aborted) setPages({ status: "failed" })
    } finally {
      if (pending.current === request) pending.current = null
    }
  }

  return { pages, toggle, clear }
}
