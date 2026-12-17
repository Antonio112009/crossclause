// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useId, useRef, useState } from "react"
import { Eye, Printer, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import type { ClauseId } from "@/lib/contract"
import { printClauseAnchor } from "@/lib/print-document"

type Preview = { revision: number; clause?: ClauseId; attempt: number }

export function ContractPreview({ href, revision, clause, unsaved }: {
  href: string; revision: number; clause?: ClauseId; unsaved: boolean
}) {
  const heading = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const frame = useRef<HTMLIFrameElement>(null)
  const [preview, setPreview] = useState<Preview>()
  const [status, setStatus] = useState<"loading" | "ready" | "unavailable">("loading")

  function load() {
    setStatus("loading")
    setPreview(current => ({ revision, clause, attempt: (current?.attempt ?? 0) + 1 }))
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

  const stale = preview && revision !== preview.revision
  return <>
    <Button className="print-control" variant="outline" aria-haspopup="dialog" aria-label="Preview saved contract"
      title="Preview saved contract" onClick={() => { load(); dialog.current?.showModal() }}>
      <Eye aria-hidden="true" /><span>Preview</span>
    </Button>
    <dialog aria-labelledby={heading} className="snapshot-dialog contract-preview" ref={dialog}
      onClose={() => setPreview(undefined)} onKeyDown={event => { if (event.key === "Escape") event.stopPropagation() }}>
      <header className="snapshot-header">
        <div><h2 id={heading}>Client preview</h2>{preview && <p>Saved revision {preview.revision}</p>}</div>
        <div className="version-actions">
          <Button size="sm" variant="outline" disabled={status !== "ready"}
            onClick={() => frame.current?.contentWindow?.print()}><Printer aria-hidden="true" /> Open print dialog</Button>
          <Button size="icon-sm" variant="ghost" aria-label="Close client preview" onClick={() => dialog.current?.close()}><X /></Button>
        </div>
      </header>
      {preview && <>
        <div className="contract-preview-status" aria-live="polite">
          {status === "loading" && <p>Loading saved preview…</p>}
          {status === "unavailable" && <p role="alert">Could not load the saved preview.</p>}
          {stale && <p>A newer saved revision is available.</p>}
          {unsaved && <p>The editor has unsaved changes.</p>}
          {(stale || status === "unavailable") && <Button size="sm" variant="outline" onClick={load}>Refresh preview</Button>}
        </div>
        <iframe key={preview.attempt} src={href + "/preview?revision=" + preview.revision} ref={frame}
          title="Saved client document" sandbox="allow-same-origin allow-modals" onLoad={loaded}
          onError={() => setStatus("unavailable")} hidden={status === "unavailable"} />
      </>}
    </dialog>
  </>
}
