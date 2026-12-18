// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useRef, useState } from "react"
import { useTranslations } from "next-intl"
import { Printer } from "lucide-react"
import { Button } from "@/components/ui/button"

export function SnapshotPrintFrame({ href }: { href: string }) {
  const t = useTranslations("clientPreview")
  const frame = useRef<HTMLIFrameElement>(null)
  const [status, setStatus] = useState<"loading" | "ready" | "unavailable">("loading")
  const [attempt, setAttempt] = useState(0)

  function loaded() {
    setStatus(frame.current?.contentDocument?.querySelector("[data-print-document]") ? "ready" : "unavailable")
  }

  return <div className="snapshot-print-view">
    <Button className="snapshot-print-launch" disabled={status !== "ready"} onClick={() => frame.current?.contentWindow?.print()}>
      <Printer aria-hidden="true" /> {t("print")}
    </Button>
    {status === "loading" && <p className="projects-empty" role="status">{t("loading")}</p>}
    {status === "unavailable" && <div>
      <p role="alert">{t("unavailable")}</p>
      <Button size="sm" variant="outline" onClick={() => {
        setStatus("loading")
        setAttempt(count => count + 1)
      }}>{t("refresh")}</Button>
    </div>}
    <iframe key={attempt} ref={frame} title={t("printFrame")} src={href} sandbox="allow-same-origin allow-modals"
      onLoad={loaded} onError={() => setStatus("unavailable")} hidden={status === "unavailable"} />
  </div>
}
