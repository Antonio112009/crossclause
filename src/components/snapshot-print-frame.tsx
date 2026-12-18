// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useEffect, useRef, useState } from "react"
import { useTranslations } from "next-intl"
import { Printer } from "lucide-react"
import { Button, buttonVariants } from "@/components/ui/button"
import { fetchSnapshotPdf } from "@/lib/snapshot-pdf"

type Pages = { status: "idle" | "loading" | "failed" | "unsupported" } | { status: "ready"; url: string }

export function SnapshotPrintFrame({ href, pdfHref }: { href: string; pdfHref?: string }) {
  const t = useTranslations("clientPreview")
  const frame = useRef<HTMLIFrameElement>(null)
  const [status, setStatus] = useState<"loading" | "ready" | "unavailable">("loading")
  const [attempt, setAttempt] = useState(0)
  const [pages, setPages] = useState<Pages>({ status: "idle" })
  const pendingPages = useRef<AbortController>(null)
  const pdfUrl = pages.status === "ready" ? pages.url : undefined

  useEffect(() => () => pendingPages.current?.abort(), [])
  useEffect(() => () => { if (pdfUrl) URL.revokeObjectURL(pdfUrl) }, [pdfUrl])

  async function togglePages() {
    if (pages.status === "ready") {
      setPages({ status: "idle" })
      return
    }
    if (!pdfHref || pendingPages.current) return
    if (!navigator.pdfViewerEnabled) {
      setPages({ status: "unsupported" })
      return
    }
    const request = new AbortController()
    pendingPages.current = request
    setPages({ status: "loading" })
    try {
      const pdf = await fetchSnapshotPdf(pdfHref, request.signal)
      if (!request.signal.aborted) setPages({ status: "ready", url: URL.createObjectURL(pdf) })
    } catch {
      if (!request.signal.aborted) setPages({ status: "failed" })
    } finally {
      pendingPages.current = null
    }
  }

  function loaded() {
    setStatus(frame.current?.contentDocument?.querySelector("[data-print-document]") ? "ready" : "unavailable")
  }

  return <div className="snapshot-print-view">
    <div className="flex flex-wrap gap-2">
      {!pdfUrl && <Button disabled={status !== "ready"} onClick={() => frame.current?.contentWindow?.print()}>
        <Printer aria-hidden="true" /> {t("print")}
      </Button>}
      {pdfHref && <Button variant="outline" disabled={status !== "ready" || pages.status === "loading" || pages.status === "unsupported"}
        onClick={togglePages}>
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
