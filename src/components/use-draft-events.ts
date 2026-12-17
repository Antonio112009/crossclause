// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useState } from "react"
import type { ConfirmedDraft } from "@/lib/draft-save"
import { contractRevisionNumber } from "@/lib/contract-links"

export function useDraftEvents(url?: string) {
  const [status, setStatus] = useState<"connecting" | "connected" | "reconnecting" | "unavailable">("connecting")
  const [incoming, setIncoming] = useState<ConfirmedDraft>()
  useEffect(() => {
    if (!url) return
    const channel = new URL(url, window.location.origin)
    const lifetime = new AbortController()
    let stream: EventSource
    let retry: number | undefined

    function connect() {
      if (lifetime.signal.aborted) return
      stream = new EventSource(channel)
      stream.onopen = () => setStatus("connected")
      stream.onerror = async () => {
        setStatus("reconnecting")
        if (stream.readyState !== EventSource.CLOSED) return
        // EventSource does not expose the HTTP status that ended a connection.
        const probe = await fetch(channel, { method: "HEAD", signal: lifetime.signal }).catch(() => undefined)
        if (lifetime.signal.aborted) return
        if (probe && [401, 403, 404].includes(probe.status)) {
          setStatus("unavailable")
          return
        }
        retry = window.setTimeout(connect, 1500)
      }
      stream.addEventListener("unavailable", () => {
        stream.close()
        setStatus("unavailable")
      })
      stream.addEventListener("revision", (event: MessageEvent<string>) => {
        const revision = contractRevisionNumber(event.lastEventId)
        if (!revision) return
        try {
          const update: ConfirmedDraft = JSON.parse(event.data)
          if (update.revision !== revision || !Array.isArray(update.draft?.order) || !update.draft.clauses) return
          channel.searchParams.set("after", String(revision))
          setIncoming(current => !current || current.revision < revision ? update : current)
        } catch {
          // A bad event must leave the working draft and its current revision intact.
        }
      })
    }

    connect()
    return () => {
      lifetime.abort()
      window.clearTimeout(retry)
      stream?.close()
    }
  }, [url])
  return { status, incoming }
}
