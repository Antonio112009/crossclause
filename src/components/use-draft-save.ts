// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import type { OrderedDraft } from "@/lib/contract"
import { sameDraft } from "@/lib/draft-merge"
import type { ConfirmedDraft, DraftSave, StoredDraft } from "@/lib/draft-save"

type Status = "saved" | "pending" | "saving" | "retry" | "conflict" | "unavailable"

export function useDraftSave(initial: OrderedDraft, current: OrderedDraft, stored: StoredDraft | undefined, writeAllowed: boolean) {
  const [status, setStatus] = useState<Status>("saved")
  const [confirmed, setConfirmed] = useState<ConfirmedDraft>({
    savedAt: stored?.savedAt, revision: stored?.revision ?? 0, draft: initial, governingLaw: stored?.governingLaw, letterhead: stored?.letterhead,
    reviewDates: stored?.reviewDates,
    briefRole: stored?.briefRole,
  })
  const [conflict, setConflict] = useState<ConfirmedDraft>()
  const latest = useRef(initial)
  const acknowledged = useRef(initial)
  const revision = useRef(stored?.revision ?? 0)
  const attempt = useRef<DraftSave | undefined>(undefined)
  const inFlight = useRef(false)
  const editorSession = useRef<string | undefined>(undefined)

  function edited(next: OrderedDraft) {
    latest.current = next
    setStatus(value => value === "saved" ? "pending" : value)
  }

  const save = useCallback(async () => {
    if (!writeAllowed || !stored?.save || inFlight.current || (latest.current === acknowledged.current && !attempt.current)) return

    editorSession.current ??= crypto.randomUUID()
    const request = attempt.current ?? {
      requestId: crypto.randomUUID(), base: revision.current, draft: latest.current, editorSessionId: editorSession.current,
    }
    attempt.current = request
    inFlight.current = true
    setStatus("saving")
    try {
      const result = await stored.save(request)
      if (result.status !== "saved") {
        if (result.status === "conflict") setConflict(result.current)
        setStatus(result.status)
        return
      }

      attempt.current = undefined
      revision.current = result.revision
      acknowledged.current = request.draft
      setConfirmed(previous => ({ ...previous, savedAt: result.savedAt, revision: result.revision, draft: request.draft }))
      setStatus(request.draft === latest.current ? "saved" : "pending")
    } catch {
      // The server may have committed the write before the response was lost.
      setStatus("retry")
    } finally {
      inFlight.current = false
    }
  }, [stored, writeAllowed])

  useEffect(() => {
    if (!writeAllowed || !stored?.canEdit || status !== "pending") return
    const timer = window.setTimeout(save, 650)
    return () => window.clearTimeout(timer)
  }, [stored, current, save, status, writeAllowed])

  useEffect(() => {
    if (!writeAllowed || status !== "retry") return
    window.addEventListener("online", save)
    return () => window.removeEventListener("online", save)
  }, [save, status, writeAllowed])

  function follow(next: ConfirmedDraft) {
    if (inFlight.current || attempt.current || revision.current >= next.revision ||
      latest.current !== acknowledged.current) return false
    revision.current = next.revision
    latest.current = acknowledged.current = next.draft
    setConfirmed(next)
    return true
  }

  function resolve(next: OrderedDraft) {
    if (!conflict) return
    revision.current = conflict.revision
    acknowledged.current = conflict.draft
    const unchanged = sameDraft(next, conflict.draft)
    latest.current = unchanged ? conflict.draft : next
    attempt.current = undefined
    setConfirmed(conflict)
    setConflict(undefined)
    setStatus(unchanged ? "saved" : "pending")
  }

  return { status, confirmed, conflict, save, edited, resolve, follow }
}
