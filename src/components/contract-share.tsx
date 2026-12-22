// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useRef, useState } from "react"
import { Share2, X } from "lucide-react"
import { useTranslations } from "next-intl"
import { Button } from "@/components/ui/button"
import type { ClauseId } from "@/lib/contract"
import { contractLink, type ContractLinkTarget } from "@/lib/contract-links"

export function ContractShare({ origin, href, revision, fixed, clause }: {
  origin: string; href: string; revision: number; fixed: boolean; clause?: ClauseId
}) {
  const t = useTranslations("contractShare")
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
      setMessage(t("copied"))
    } catch {
      setMessage(t("copyManually"))
    }
  }

  return <>
    <Button size="sm" variant="outline" className="contract-share-trigger" aria-label={t("title")} onClick={show}><Share2 /><span>{t("share")}</span></Button>
    <dialog aria-labelledby="share-dialog-title" className="snapshot-dialog contract-share-dialog" ref={dialog}
      onKeyDown={event => { if (event.key === "Escape") event.stopPropagation() }}>
      <header className="snapshot-header">
        <h2 id="share-dialog-title">{t("title")}</h2>
        <Button size="icon-sm" variant="ghost" aria-label={t("close")} onClick={() => dialog.current?.close()}><X /></Button>
      </header>
      <div className="contract-share-body">
        <p>{t("help")}</p>
        <Button variant="outline" onClick={() => copy({})}>{t("draft")}</Button>
        <Button variant="outline" onClick={() => copy({ revision })}>{t("revision", { revision })}</Button>
        <Button variant="outline" disabled={!clause} onClick={() => copy({ clause, revision: fixed ? revision : undefined })}>
          {t(fixed ? "fixedClause" : "liveClause")}
        </Button>
        {link && <label className="identity-input">{t("link")}
          <input value={link} readOnly onFocus={event => event.target.select()} />
        </label>}
        {message && <p role="status">{message}</p>}
      </div>
    </dialog>
  </>
}
