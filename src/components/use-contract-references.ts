// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import type { ContractReferences } from "@/lib/contract-references"

export type ContractReferenceState = ContractReferences & { status: "loading" | "ready" | "failed" }
const none: ContractReferences = { outgoing: [], incoming: [] }

export function useContractReferences(href: string | undefined, revision: number) {
  const [state, setState] = useState<ContractReferenceState>({ ...none, status: href ? "loading" : "ready" })
  const request = useRef<AbortController | null>(null)

  const refresh = useCallback(async () => {
    if (!href) return
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    try {
      const response = await fetch(href, { signal: controller.signal, redirect: "error" })
      if (!response.ok) throw Error()
      const references = await response.json() as ContractReferences
      if (!controller.signal.aborted) setState({ ...references, status: "ready" })
    } catch {
      // Access may have ended, so earlier entries cannot stay on screen.
      if (!controller.signal.aborted) setState({ ...none, status: "failed" })
    }
  }, [href])

  useEffect(() => {
    void refresh()
    const onFocus = () => void refresh()
    window.addEventListener("focus", onFocus)
    return () => {
      window.removeEventListener("focus", onFocus)
      request.current?.abort()
    }
  }, [refresh, revision])

  return { ...state, refresh }
}
