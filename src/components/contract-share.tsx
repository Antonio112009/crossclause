// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useRef, useState } from "react"
import { Share2, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import type { ClauseId } from "@/lib/contract"
import { contractLink, type ContractLinkTarget } from "@/lib/contract-links"

export function ContractShare({ origin, href, revision, fixed, clause }: {
  origin: string; href: string; revision: number; fixed: boolean; clause?: ClauseId
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [link, setLink] = useState("")
  const [message, setMessage] = useState("")

  function show() {
    setLink("")
    setMessage("")
    dialog.current?.showModal()
  }

  async function copy(target: ContractLinkTarget) {
    const url = new URL(contractLink(href, target), origin).href
    setLink(url)
    try {
      await navigator.clipboard.writeText(url)
      setMessage("Link copied.")
    } catch {
      setMessage("Select the link and copy it.")
    }
  }

  return <>
    <Button size="sm" variant="outline" className="contract-share-trigger" aria-label="Share contract" onClick={show}><Share2 /><span>Share</span></Button>
    <dialog aria-labelledby="share-dialog-title" className="snapshot-dialog contract-share-dialog" ref={dialog}
      onKeyDown={event => { if (event.key === "Escape") event.stopPropagation() }}>
      <header className="snapshot-header">
        <h2 id="share-dialog-title">Share contract</h2>
        <Button size="icon-sm" variant="ghost" aria-label="Close sharing" onClick={() => dialog.current?.close()}><X /></Button>
      </header>
      <div className="contract-share-body">
        <p>Recipients sign in with their existing project access.</p>
        <Button variant="outline" onClick={() => copy({})}>Copy live draft link</Button>
        <Button variant="outline" onClick={() => copy({ revision })}>Copy fixed revision {revision} link</Button>
        <Button variant="outline" disabled={!clause} onClick={() => copy({ clause, revision: fixed ? revision : undefined })}>
          Copy {fixed ? "fixed" : "live"} clause link
        </Button>
        {link && <label className="identity-input">Share link
          <input value={link} readOnly onFocus={event => event.target.select()} />
        </label>}
        {message && <p role="status">{message}</p>}
      </div>
    </dialog>
  </>
}
