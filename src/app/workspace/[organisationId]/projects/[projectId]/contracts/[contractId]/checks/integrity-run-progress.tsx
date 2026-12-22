// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useRouter } from "next/navigation"
import { useEffect, useState } from "react"

const progressInterval = 2_500
const recoveryInterval = 7_500

export function IntegrityRunProgress({ href, watching, delayed }: { href: string; watching: string; delayed: string }) {
  const router = useRouter()
  const [unavailable, setUnavailable] = useState(false)

  useEffect(() => {
    const lifetime = new AbortController()
    let timer: number | undefined
    let pending = false

    function schedule(delay: number) {
      window.clearTimeout(timer)
      if (!lifetime.signal.aborted && document.visibilityState === "visible") timer = window.setTimeout(check, delay)
    }

    async function check() {
      if (pending || lifetime.signal.aborted || document.visibilityState !== "visible") return
      pending = true
      let next = progressInterval
      try {
        const signal = AbortSignal.any([lifetime.signal, AbortSignal.timeout(recoveryInterval)])
        const response = await fetch(href, { signal })
        if (response.status === 401 || response.status === 403 || response.status === 404) {
          if (!lifetime.signal.aborted && document.visibilityState === "visible") router.refresh()
          next = recoveryInterval
          return
        }
        if (!response.ok) throw Error("run_progress_unavailable")
        const { changed } = await response.json()
        if (lifetime.signal.aborted || document.visibilityState !== "visible") return
        setUnavailable(false)
        if (changed) {
          router.refresh()
          next = recoveryInterval
        }
      } catch {
        if (!lifetime.signal.aborted) setUnavailable(true)
        next = recoveryInterval
      } finally {
        pending = false
        schedule(next)
      }
    }

    function visibility() { schedule(0) }
    schedule(progressInterval)
    document.addEventListener("visibilitychange", visibility)
    return () => {
      lifetime.abort()
      window.clearTimeout(timer)
      document.removeEventListener("visibilitychange", visibility)
    }
  }, [href, router])

  return <p role="status">{unavailable ? delayed : watching}</p>
}
