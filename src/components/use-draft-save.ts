// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import type { OrderedDraft } from "@/lib/contract"
import type { DraftSave, StoredDraft } from "@/lib/draft-save"

type Status = "saved" | "pending" | "saving" | "retry" | "conflict" | "unavailable"

export function useDraftSave(initial: OrderedDraft, current: OrderedDraft, stored?: StoredDraft) {
  const [status, setStatus] = useState<Status>("saved")
  const [savedAt, setSavedAt] = useState(stored?.savedAt)
  const latest = useRef(initial)
  const acknowledged = useRef(initial)
  const revision = useRef(stored?.revision ?? 0)
  const attempt = useRef<DraftSave | undefined>(undefined)
  const inFlight = useRef(false)

  function edited(next: OrderedDraft) {
    latest.current = next
    setStatus(value => value === "saved" ? "pending" : value)
  }

  const save = useCallback(async () => {
    if (!stored?.canEdit || inFlight.current || (latest.current === acknowledged.current && !attempt.current)) return

    const request = attempt.current ?? { requestId: crypto.randomUUID(), base: revision.current, draft: latest.current }
    attempt.current = request
    inFlight.current = true
    setStatus("saving")
    try {
      const result = await stored.save(request)
      if (result.status !== "saved") {
        setStatus(result.status)
        return
      }

      attempt.current = undefined
      revision.current = result.revision
      acknowledged.current = request.draft
      setSavedAt(result.savedAt)
      setStatus(request.draft === latest.current ? "saved" : "pending")
    } catch {
      // The server may have committed the write before the response was lost.
      setStatus("retry")
    } finally {
      inFlight.current = false
    }
  }, [stored])

  useEffect(() => {
    if (!stored?.canEdit || status !== "pending") return
    const timer = window.setTimeout(save, 650)
    return () => window.clearTimeout(timer)
  }, [stored, current, save, status])

  return { status, savedAt, save, edited }
}
