// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import type { OrderedDraft } from "@/lib/contract"
import { sameDraft } from "@/lib/draft-merge"
import type { ConfirmedDraft, DraftSave, StoredDraft } from "@/lib/draft-save"

type Status = "saved" | "pending" | "saving" | "retry" | "conflict" | "signed-out" | "unavailable"

function retryDelay(status: Status, failures: number) {
  // A signed-out tab resumes when its connection returns, so the timer is only a fallback.
  return status === "signed-out" || failures > 10 ? 15_000 : 3000
}

export function useDraftSave(initial: OrderedDraft, current: OrderedDraft, stored: StoredDraft | undefined, writeAllowed: boolean) {
  const [status, setStatus] = useState<Status>("saved")
  const [confirmed, setConfirmed] = useState<ConfirmedDraft>({
    savedAt: stored?.savedAt, revision: stored?.revision ?? 0, draft: initial, governingLaw: stored?.governingLaw, letterhead: stored?.letterhead,
    reviewDates: stored?.reviewDates,
    briefRole: stored?.briefRole,
  })
  const [failures, setFailures] = useState(0)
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

  const send = useCallback(async (automatic: boolean) => {
    if (!writeAllowed || !stored?.save || (latest.current === acknowledged.current && !attempt.current)) return
    if (inFlight.current) {
      if (!automatic) setStatus("saving")
      return
    }

    editorSession.current ??= crypto.randomUUID()
    const request = attempt.current ?? {
      requestId: crypto.randomUUID(), base: revision.current, draft: latest.current, editorSessionId: editorSession.current,
    }
    attempt.current = request
    inFlight.current = true
    // Keep the failure visible while repeating the request in the background.
    if (!automatic) setStatus("saving")
    try {
      const result = await stored.save(request)
      if (result.status !== "saved") {
        if (result.status === "conflict") setConflict(result.current)
        setStatus(result.status)
        setFailures(count => count + 1)
        return
      }

      attempt.current = undefined
      setFailures(0)
      revision.current = result.revision
      acknowledged.current = request.draft
      setConfirmed(previous => ({ ...previous, savedAt: result.savedAt, revision: result.revision, draft: request.draft }))
      setStatus(request.draft === latest.current ? "saved" : "pending")
    } catch {
      // The server may have committed the write before the response was lost.
      setStatus("retry")
      setFailures(count => count + 1)
    } finally {
      inFlight.current = false
    }
  }, [stored, writeAllowed])
  const save = useCallback(() => send(false), [send])
  const repeat = useCallback(() => void send(true), [send])

  useEffect(() => {
    if (!writeAllowed || !stored?.canEdit || status !== "pending") return
    const timer = window.setTimeout(save, 650)
    return () => window.clearTimeout(timer)
  }, [stored, current, save, status, writeAllowed])

  useEffect(() => {
    if (!writeAllowed || (status !== "retry" && status !== "signed-out")) return
    const timer = window.setTimeout(repeat, retryDelay(status, failures))
    window.addEventListener("online", repeat)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener("online", repeat)
    }
  }, [failures, repeat, status, writeAllowed])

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

  return { status, confirmed, conflict, save, repeat, edited, resolve, follow }
}
