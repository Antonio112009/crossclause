// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useEffect, useRef, type ReactNode } from "react"

export function ComparisonSources({ children }: { children: ReactNode }) {
  const content = useRef<HTMLDivElement>(null)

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

  return <div ref={content}>{children}</div>
}
