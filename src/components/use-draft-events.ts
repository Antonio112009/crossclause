// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useRef, useState } from "react"
import type { ConfirmedDraft, DraftParticipant } from "@/lib/draft-save"
import { contractRevisionNumber } from "@/lib/contract-links"

export function useDraftEvents(url: string | undefined, mode: DraftParticipant["mode"]) {
  const [status, setStatus] = useState<"connecting" | "connected" | "reconnecting" | "unavailable">("connecting")
  const [incoming, setIncoming] = useState<ConfirmedDraft>()
  const [colleagues, setColleagues] = useState<DraftParticipant[]>([])
  const tab = useRef<string | undefined>(undefined)
  const seen = useRef<number | undefined>(undefined)
  useEffect(() => {
    if (!url) return
    const channel = new URL(url, window.location.origin)
    tab.current ??= crypto.randomUUID()
    channel.searchParams.set("tab", tab.current)
    channel.searchParams.set("mode", mode)
    if (seen.current) channel.searchParams.set("after", String(seen.current))
    const lifetime = new AbortController()
    let stream: EventSource
    let retry: number | undefined

    function connect() {
      if (lifetime.signal.aborted) return
      stream = new EventSource(channel)
      stream.onopen = () => { if (!lifetime.signal.aborted) setStatus("connected") }
      stream.onerror = async () => {
        if (lifetime.signal.aborted) return
        setStatus("reconnecting")
        setColleagues([])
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
        if (lifetime.signal.aborted) return
        stream.close()
        setStatus("unavailable")
        setColleagues([])
      })
      stream.addEventListener("revision", (event: MessageEvent<string>) => {
        if (lifetime.signal.aborted) return
        const revision = contractRevisionNumber(event.lastEventId)
        if (!revision) return
        try {
          const update: ConfirmedDraft = JSON.parse(event.data)
          if (update.revision !== revision || !Array.isArray(update.draft?.order) || !update.draft.clauses) return
          if (seen.current === undefined || seen.current < revision) {
            seen.current = revision
            channel.searchParams.set("after", String(revision))
            setIncoming(update)
          }
        } catch {
          // A bad event must leave the working draft and its current revision intact.
        }
      })
      stream.addEventListener("presence", (event: MessageEvent<string>) => {
        if (lifetime.signal.aborted) return
        try {
          const people: DraftParticipant[] = JSON.parse(event.data)
          if (Array.isArray(people) && people.every(person => typeof person?.id === "string" &&
            typeof person.name === "string" && (person.mode === "editing" || person.mode === "viewing"))) {
            setColleagues(people)
          }
        } catch {
          // Keep the last known list until the next complete update.
        }
      })
    }

    connect()
    return () => {
      lifetime.abort()
      window.clearTimeout(retry)
      stream?.close()
    }
  }, [mode, url])
  return { status, incoming, colleagues }
}
