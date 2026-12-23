// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useEffect, useRef, useState, type ReactNode } from "react"

const shown = new Set<string>()

/**
 * Hides a page restored from browser history until access is checked again. Pass a `version` that is new for each server
 * render to cover pages that the router itself restores after a move within the application.
 */
export function RecheckOnRestore({ version, children }: { version?: string; children: ReactNode }) {
  const content = useRef<HTMLDivElement>(null)
  const [restored] = useState(() => version !== undefined && shown.has(version) ? version : undefined)
  const stale = version !== undefined && restored === version

  useEffect(() => {
    if (stale) window.location.reload()
    else if (version !== undefined) shown.add(version)
  }, [stale, version])

  useEffect(() => {
    function hideOnCache(event: PageTransitionEvent) {
      if (event.persisted && content.current) content.current.hidden = true
    }

    function refreshOnRestore(event: PageTransitionEvent) {
      if (!event.persisted) return
      hideOnCache(event)
      window.location.reload()
    }

    window.addEventListener("pagehide", hideOnCache)
    window.addEventListener("pageshow", refreshOnRestore)
    return () => {
      window.removeEventListener("pagehide", hideOnCache)
      window.removeEventListener("pageshow", refreshOnRestore)
    }
  }, [])

  return <div ref={content} hidden={stale}>{children}</div>
}
