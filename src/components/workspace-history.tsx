// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { Suspense, useEffect, useLayoutEffect, useRef, type RefObject } from "react"
import { usePathname, useSearchParams } from "next/navigation"

function address(path: string, query: URLSearchParams) {
  return query.size ? `${path}?${query}` : path
}

function OpenPage({ shown }: { shown: RefObject<string | undefined> }) {
  const current = address(usePathname(), new URLSearchParams(useSearchParams()))
  // The router changes the address in the same commit. A later effect would leave a gap in which Back is missed.
  useLayoutEffect(() => { shown.current = current }, [current, shown])
  return null
}

export function RecheckWorkspaceHistory() {
  const shown = useRef<string>(undefined)

  // The browser calls these listeners in the order they were added. Add this one once and outside the Suspense boundary,
  // which hydrates later, so that it runs before the router's own listener.
  useEffect(() => {
    function reopenWorkspacePage(event: PopStateEvent) {
      const { href, pathname, search } = window.location
      const open = shown.current
      if (!/^\/workspace(?:\/|$)/.test(pathname) || address(pathname, new URLSearchParams(search)) === open) return
      // The router would restore the page from memory. Load it again, so the server checks the viewer's access first.
      event.stopImmediatePropagation()
      window.setTimeout(() => {
        const leaves = window.dispatchEvent(new Event("beforeunload", { cancelable: true }))
        if (leaves || !open) return window.location.reload()
        // The browser asks about unsaved text. Whoever stays needs the address of the page that is still open.
        History.prototype.replaceState.call(window.history, null, "", open)
        window.location.replace(href)
      }, 0)
    }

    window.addEventListener("popstate", reopenWorkspacePage, true)
    return () => window.removeEventListener("popstate", reopenWorkspacePage, true)
  }, [])

  return <Suspense><OpenPage shown={shown} /></Suspense>
}
