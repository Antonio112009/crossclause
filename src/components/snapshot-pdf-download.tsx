// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useState } from "react"
import { useTranslations } from "next-intl"
import { Button } from "@/components/ui/button"
import { fetchClientPdf } from "@/lib/client-pdf-request"

export function SnapshotPdfDownload({ href, revision }: { href: string; revision: number }) {
  const t = useTranslations("clientPreview")
  const [state, setState] = useState<"idle" | "pending" | "failed">("idle")

  async function download() {
    setState("pending")
    try {
      const url = URL.createObjectURL(await fetchClientPdf(href))
      const link = document.createElement("a")
      link.href = url
      link.download = `crossclause-draft-revision-${revision}.pdf`
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000)
      setState("idle")
    } catch {
      setState("failed")
    }
  }

  return <>
    <Button className="mt-3" type="button" variant="outline" disabled={state === "pending"} onClick={download}>
      {t(state === "pending" ? "pdfPending" : state === "failed" ? "pdfRetry" : "pdfDownload")}
    </Button>
    {state === "failed" && <p className="identity-error" role="alert">{t("pdfFailed")}</p>}
  </>
}
