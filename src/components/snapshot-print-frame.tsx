// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useRef, useState } from "react"
import { Printer } from "lucide-react"
import { Button } from "@/components/ui/button"

export function SnapshotPrintFrame({ href }: { href: string }) {
  const frame = useRef<HTMLIFrameElement>(null)
  const [status, setStatus] = useState<"loading" | "ready" | "unavailable">("loading")

  function loaded() {
    setStatus(frame.current?.contentDocument?.querySelector("[data-print-document]") ? "ready" : "unavailable")
  }

  return <div className="snapshot-print-view">
    <Button className="snapshot-print-launch" disabled={status !== "ready"} onClick={() => frame.current?.contentWindow?.print()}>
      <Printer aria-hidden="true" /> Open print dialog
    </Button>
    {status === "loading" && <p className="projects-empty" role="status">Loading the saved print view…</p>}
    {status === "unavailable" && <p role="alert">Could not load the saved print view. Reopen it to try again.</p>}
    <iframe ref={frame} title="Printable contract" src={href} sandbox="allow-same-origin allow-modals" onLoad={loaded}
      hidden={status === "unavailable"} />
  </div>
}
