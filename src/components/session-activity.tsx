// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useEffect } from "react"

const interval = 5 * 60 * 1000

export function SessionActivity() {
  useEffect(() => {
    let reported = -Infinity
    function report() {
      const now = performance.now()
      if (now - reported < interval) return
      reported = now
      // A failed renewal is repeated with later activity.
      void fetch("/api/session", { method: "POST" }).catch(() => undefined)
    }

    window.addEventListener("keydown", report, true)
    window.addEventListener("pointerdown", report, true)
    return () => {
      window.removeEventListener("keydown", report, true)
      window.removeEventListener("pointerdown", report, true)
    }
  }, [])

  return null
}
