// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useId, useRef, useState, type Ref } from "react"
import { ExternalLink, Eye, Printer, X } from "lucide-react"
import { useTranslations } from "next-intl"
import { Button, buttonVariants } from "@/components/ui/button"
import { usePdfPages } from "@/components/use-pdf-pages"
import { CopySubstitutionList } from "@/components/copy-substitution-list"
import { LetterheadMarginWarnings } from "@/components/letterhead-margin-warnings"
import type { ClauseId, OrderedDraft } from "@/lib/contract"
import { pendingCopySubstitutions, type TextVariable } from "@/lib/text-variables"
import { letterheadPaper, letterheadTypefaces, plainLetterhead, type RevisionLetterhead } from "@/lib/letterheads"
import { printClauseAnchor } from "@/lib/print-document"

type PreviewLayout = RevisionLetterhead | null
type Preview = { revision: number; clause?: ClauseId; letterhead: PreviewLayout; attempt: number; substitutions: TextVariable[] }

export function ContractPreview({ href, revision, clause, letterhead, unsaved, paginated, triggerRef, savedDraft, copySubstitutions }: {
  href: string; revision: number; clause?: ClauseId; letterhead: PreviewLayout; unsaved: boolean; paginated?: boolean
  triggerRef?: Ref<HTMLButtonElement>; savedDraft: OrderedDraft; copySubstitutions?: TextVariable[]
}) {
  const t = useTranslations("clientPreview")
  const heading = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const frame = useRef<HTMLIFrameElement>(null)
  const [preview, setPreview] = useState<Preview>()
  const [status, setStatus] = useState<"loading" | "ready" | "unavailable">("loading")

  const { pages, toggle, clear } = usePdfPages()
  const pdfUrl = pages.status === "ready" ? pages.url : undefined

  function load() {
    clear()
    setStatus("loading")
    const substitutions = pendingCopySubstitutions(savedDraft, copySubstitutions ?? [])
    setPreview(current => ({ revision, clause, letterhead, substitutions, attempt: (current?.attempt ?? 0) + 1 }))
  }

  function loaded() {
    const content = frame.current?.contentDocument
    if (!content?.querySelector("[data-print-document]")) {
      setStatus("unavailable")
      return
    }
    const section = preview?.clause ? content.getElementById(printClauseAnchor(preview.clause)) : null
    const scroll = content.scrollingElement
    if (section && scroll) scroll.scrollTop += section.getBoundingClientRect().top
    setStatus("ready")
  }

  const previewHref = preview && href + "/preview?revision=" + preview.revision
  const pdfHref = paginated && preview ? href + "/preview/pdf?revision=" + preview.revision : undefined
  const newTabHref = previewHref && preview?.clause ? previewHref + "#" + printClauseAnchor(preview.clause) : previewHref
  const stale = preview && revision !== preview.revision
  const layout = preview?.letterhead
  const paper = letterheadPaper[layout?.paper ?? plainLetterhead.paper].label
  const wordFont = letterheadTypefaces[layout?.typeface ?? plainLetterhead.typeface].word
  return <>
    <Button ref={triggerRef} className="print-control" variant="outline" aria-haspopup="dialog" aria-label={t("open")}
      title={t("open")} onClick={() => { load(); dialog.current?.showModal() }}>
      <Eye aria-hidden="true" /><span>{t("button")}</span>
    </Button>
    <dialog aria-labelledby={heading} className="snapshot-dialog contract-preview" ref={dialog}
      onClose={() => { clear(); setPreview(undefined) }} onKeyDown={event => { if (event.key === "Escape") event.stopPropagation() }}>
      <header className="snapshot-header">
        <div className="min-w-0 wrap-anywhere">
          <h2 id={heading}>{t("title")}</h2>
          {preview && <p>{t("revision", { revision: preview.revision })}</p>}
          {preview && status === "ready" && <p>
            {layout ? t("letterhead", { name: layout.name, version: layout.version, paper }) : t("plainLayout", { paper })}
          </p>}
          {preview && <CopySubstitutionList fields={preview.substitutions} />}
        </div>
        <div className="version-actions">
          {status === "ready" && !pdfUrl && newTabHref && <a className={buttonVariants({ variant: "outline", size: "sm" })}
            href={newTabHref} target="_blank" rel="noopener noreferrer" onClick={() => dialog.current?.close()}>
            <ExternalLink aria-hidden="true" /> {t("newTab")}
          </a>}
          {!pdfUrl && <Button size="sm" variant="outline" disabled={status !== "ready"}
            onClick={() => frame.current?.contentWindow?.print()}><Printer aria-hidden="true" /> {t("print")}</Button>}
          {pdfHref && <Button size="sm" variant="outline"
            disabled={status !== "ready" || pages.status === "loading" || pages.status === "unsupported"}
            onClick={() => toggle(pdfHref, "POST")}>
            {t(pdfUrl ? "pagesBack" : pages.status === "loading" ? "pagesPending" : pages.status === "failed" ? "pagesRetry" : "pagesOpen")}
          </Button>}
          <Button size="icon-sm" variant="ghost" aria-label={t("close")} onClick={() => dialog.current?.close()}><X /></Button>
        </div>
      </header>
      {preview && <>
        <div className="contract-preview-status" aria-live="polite">
          {status === "ready" && <p>{t("wordPagination", { font: wordFont })}</p>}
          {status === "loading" && <p>{t("loading")}</p>}
          {status === "unavailable" && <p role="alert">{t("unavailable")}</p>}
          {pages.status === "failed" && <p role="alert">{t("pagesFailed")}</p>}
          {pages.status === "unsupported" && <p>{t("draftPagesUnsupported")}</p>}
          {stale && <p>{t("stale")}</p>}
          {unsaved && <p>{t("unsaved")}</p>}
          {(stale || status === "unavailable") && <Button size="sm" variant="outline" onClick={load}>{t("refresh")}</Button>}
        </div>
        {status === "ready" && layout && <LetterheadMarginWarnings style={layout} />}
        <iframe key={preview.attempt} src={previewHref} ref={frame}
          title={t("frame")} sandbox="allow-same-origin allow-modals" onLoad={loaded}
          onError={() => setStatus("unavailable")} hidden={status === "unavailable" || Boolean(pdfUrl)} />
        {pdfUrl && <iframe title={t("pagesFrame")} src={`${pdfUrl}#toolbar=0`} referrerPolicy="no-referrer" />}
      </>}
    </dialog>
  </>
}
