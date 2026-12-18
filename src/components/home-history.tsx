// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useEffect } from "react"

export function RecheckHomeHistory() {
  useEffect(() => {
    function openFreshHome(event: PopStateEvent) {
      if (window.location.pathname !== "/workspace") return
      // Avoid restoring the earlier router entry while requesting the current account's cards.
      event.stopImmediatePropagation()
      window.setTimeout(() => window.location.reload(), 0)
    }

    window.addEventListener("popstate", openFreshHome, true)
    return () => window.removeEventListener("popstate", openFreshHome, true)
  }, [])

  return null
}
