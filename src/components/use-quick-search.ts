// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useState } from "react"
import type { QuickSearchResults } from "@/lib/quick-search"

const typingPause = 150

/** Asks for matching projects and contracts while a search is open. A named project's contracts come first. */
export function useQuickSearch({ open, organisationId, query, project }: {
  open: boolean; organisationId: string; query: string; project?: string
}) {
  // Results are null when the request failed.
  const [answer, setAnswer] = useState<{ query: string; found: QuickSearchResults | null }>()

  useEffect(() => {
    if (!open) return
    const request = new AbortController()
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch(`/api/organisations/${organisationId}/quick-search${project ? `?project=${project}` : ""}`, {
          headers: { "x-quick-search": encodeURIComponent(query) }, cache: "no-store", signal: request.signal,
        })
        const results = response.ok ? await response.json() as QuickSearchResults : null
        if (!request.signal.aborted) setAnswer({ query, found: results })
      } catch {
        if (!request.signal.aborted) setAnswer({ query, found: null })
      }
    }, query ? typingPause : 0)
    return () => {
      window.clearTimeout(timer)
      request.abort()
    }
  }, [open, organisationId, project, query])

  return { answer, reset: () => setAnswer(undefined) }
}
