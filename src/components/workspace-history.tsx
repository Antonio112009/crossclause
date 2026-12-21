// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useEffect } from "react"

export function RecheckWorkspaceHistory() {
  useEffect(() => {
    function reopenWorkspaceView(event: PopStateEvent) {
      const path = window.location.pathname
      if (path !== "/workspace" && !/^\/workspace\/[^/]+\/(?:notifications|bank-details|projects\/[^/]+\/contracts\/[^/]+\/settings\/payment-instructions)$/.test(path)) return
      // Recheck the viewer's access before restoring a protected list from browser history.
      event.stopImmediatePropagation()
      window.setTimeout(() => window.location.reload(), 0)
    }

    window.addEventListener("popstate", reopenWorkspaceView, true)
    return () => window.removeEventListener("popstate", reopenWorkspaceView, true)
  }, [])

  return null
}
