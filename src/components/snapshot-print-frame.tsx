// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useEffect, useRef, useState } from "react"
import { useTranslations } from "next-intl"
import { Printer } from "lucide-react"
import { Button, buttonVariants } from "@/components/ui/button"
import { usePdfPages } from "@/components/use-pdf-pages"

export function SnapshotPrintFrame({ href, pdfHref }: { href: string; pdfHref?: string }) {
  const t = useTranslations("clientPreview")
  const frame = useRef<HTMLIFrameElement>(null)
  const [status, setStatus] = useState<"loading" | "ready" | "unavailable">("loading")
  const [attempt, setAttempt] = useState(0)
  const { pages, toggle } = usePdfPages()
  const pdfUrl = pages.status === "ready" ? pages.url : undefined

  function loaded() {
    setStatus(frame.current?.contentDocument?.querySelector("[data-print-document]") ? "ready" : "unavailable")
  }

  // The frame is in the server response, so it can finish loading before this component can hear its load event.
  useEffect(() => {
    const loadedDocument = frame.current?.contentDocument
    if (!loadedDocument || (loadedDocument.readyState === "complete" && loadedDocument.URL !== "about:blank")) loaded()
  }, [])

  return <div className="snapshot-print-view">
    <div className="flex flex-wrap gap-2">
      {!pdfUrl && <Button disabled={status !== "ready"} onClick={() => frame.current?.contentWindow?.print()}>
        <Printer aria-hidden="true" /> {t("print")}
      </Button>}
      {pdfHref && <Button variant="outline" disabled={status !== "ready" || pages.status === "loading" || pages.status === "unsupported"}
        onClick={() => toggle(pdfHref)}>
        {t(pdfUrl ? "pagesBack" : pages.status === "loading" ? "pagesPending" : pages.status === "failed" ? "pagesRetry" : "pagesOpen")}
      </Button>}
      {pdfUrl && <a className={buttonVariants({ variant: "outline" })} href={pdfUrl} target="_blank" rel="noopener noreferrer">
        {t("pagesNewTab")}
      </a>}
    </div>
    {pages.status === "failed" && <p className="identity-error" role="alert">{t("pagesFailed")}</p>}
    {pages.status === "unsupported" && <p role="status">{t("pagesUnsupported")}</p>}
    {status === "loading" && <p className="projects-empty" role="status">{t("loading")}</p>}
    {status === "unavailable" && <div>
      <p role="alert">{t("unavailable")}</p>
      <Button size="sm" variant="outline" onClick={() => {
        setStatus("loading")
        setAttempt(count => count + 1)
      }}>{t("refresh")}</Button>
    </div>}
    <iframe key={attempt} ref={frame} title={t("printFrame")} src={href} sandbox="allow-same-origin allow-modals"
      onLoad={loaded} onError={() => setStatus("unavailable")} hidden={status === "unavailable" || Boolean(pdfUrl)} />
    {pdfUrl && <iframe title={t("pagesFrame")} src={`${pdfUrl}#toolbar=0`} referrerPolicy="no-referrer" />}
  </div>
}
