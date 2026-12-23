// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useEffect, useId, useRef, useState, type FormEvent, type Ref } from "react"
import type { Editor } from "@tiptap/react"
import { closeHistory } from "@tiptap/pm/history"
import type { Node as ProseMirrorNode } from "@tiptap/pm/model"
import { FileSymlink, X } from "lucide-react"
import { useTranslations } from "next-intl"
import { Button } from "@/components/ui/button"
import { referenceRelationshipLabels, referenceWordingLimit, type ReferenceRelationship } from "@/lib/contract"
import { referenceVariable, type ReferenceContract, type ReferenceDestination } from "@/lib/contract-references"

type Loaded<Value> = { status: "loading" | "failed" } | { status: "loaded"; value: Value }

async function read<Value>(href: string, signal: AbortSignal) {
  const response = await fetch(href, { signal, redirect: "error" })
  if (!response.ok) throw Error()
  return await response.json() as Value
}

export function ContractReferenceDialog({ editor, href, triggerRef, onLinked }: {
  editor: Editor; href: string; triggerRef?: Ref<HTMLButtonElement>; onLinked: () => void
}) {
  const t = useTranslations("contractReferences")
  const typeText = useTranslations("clauseLink.relationships")
  const id = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const request = useRef<AbortController | null>(null)
  const [selection, setSelection] = useState<{ doc: ProseMirrorNode; from: number; to: number } | null>(null)
  const [shown, setShown] = useState(false)
  const [contracts, setContracts] = useState<Loaded<ReferenceContract[]>>({ status: "loading" })
  const [contract, setContract] = useState<ReferenceContract>()
  const [destination, setDestination] = useState<Loaded<ReferenceDestination>>()
  const [clause, setClause] = useState("")
  const [wording, setWording] = useState("")
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState("")

  useEffect(() => () => request.current?.abort(), [])
  useEffect(() => {
    if (shown && dialog.current && !dialog.current.open) dialog.current.showModal()
  }, [shown])

  function startRequest() {
    request.current?.abort()
    return request.current = new AbortController()
  }

  async function show() {
    if (!editor.isEditable) return
    const { doc, selection: { from, to, $from, $to } } = editor.state
    const usable = $from.sameParent($to) && $from.parent.inlineContent
    setSelection(usable ? { doc, from, to } : null)
    setMessage(usable ? "" : t("cursor"))
    setContract(undefined)
    setDestination(undefined)
    setClause("")
    setWording(doc.textBetween(from, to).trim().slice(0, referenceWordingLimit))
    setContracts({ status: "loading" })
    setShown(true)
    if (!usable) return
    const { signal } = startRequest()
    try {
      const value = await read<ReferenceContract[]>(href + "?contracts", signal)
      if (!signal.aborted) setContracts({ status: "loaded", value })
    } catch {
      if (!signal.aborted) setContracts({ status: "failed" })
    }
  }

  async function chooseContract(chosen: ReferenceContract | undefined) {
    setContract(chosen)
    setClause("")
    setMessage("")
    if (!chosen) return
    const { signal } = startRequest()
    setDestination({ status: "loading" })
    try {
      const query = new URLSearchParams({ project: chosen.projectId, contract: chosen.contractId })
      const value = await read<ReferenceDestination>(`${href}?${query}`, signal)
      if (!signal.aborted) setDestination({ status: "loaded", value })
    } catch {
      if (!signal.aborted) setDestination({ status: "failed" })
    }
  }

  function chooseClause(chosen: string) {
    setClause(chosen)
    const number = destination?.status === "loaded" && destination.value.clauses.find(item => item.id === chosen)?.number
    if (number && contract && selection?.from === selection?.to) {
      setWording(t("defaultWording", { number, contract: contract.title }).slice(0, referenceWordingLimit))
    }
  }

  async function insert(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!selection || !contract || destination?.status !== "loaded" || !clause || saving) return
    const field = referenceVariable(crypto.randomUUID(), wording)
    if (!field) {
      setMessage(t("invalidWording"))
      return
    }
    const relationship = new FormData(event.currentTarget).get("relationship")
    const { signal } = startRequest()
    setSaving(true)
    setMessage("")
    // Store the destination first: a link that never reaches a saved draft is ignored.
    const saved = await fetch(href, {
      method: "POST", signal, redirect: "error", headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "link", id: field.id, revision: destination.value.revision, clause, relationship, wording: field.value,
        target: { projectId: contract.projectId, contractId: contract.contractId } }),
    }).then(response => response.ok, () => false)
    setSaving(false)
    if (signal.aborted) return
    if (!saved) {
      setMessage(t("saveFailed"))
      return
    }
    if (editor.isDestroyed || !editor.isEditable || !editor.state.doc.eq(selection.doc)) {
      setMessage(t("reopen"))
      return
    }
    editor.chain().command(({ tr }) => { closeHistory(tr); return true })
      .insertContentAt({ from: selection.from, to: selection.to }, { type: "textVariable", attrs: field }).run()
    editor.view.dispatch(closeHistory(editor.state.tr))
    onLinked()
    dialog.current?.close()
    editor.view.focus()
  }

  const projects = contracts.status === "loaded" ? Map.groupBy(contracts.value, item => item.projectId) : undefined
  return <>
    <Button ref={triggerRef} size="icon-sm" variant="ghost" type="button" aria-label={t("insertTitle")} title={t("insertTitle")}
      aria-haspopup="dialog" onClick={show}><FileSymlink aria-hidden="true" /></Button>
    <dialog aria-labelledby={`${id}-title`} className="snapshot-dialog contract-share-dialog" ref={dialog}
      onClose={() => {
        request.current?.abort()
        setShown(false)
        setSelection(null)
      }} onKeyDown={event => { if (event.key === "Escape") event.stopPropagation() }}>
      <header className="snapshot-header">
        <h2 id={`${id}-title`}>{t("insertTitle")}</h2>
        <Button size="icon-sm" variant="ghost" type="button" aria-label={t("close")} onClick={() => dialog.current?.close()}><X /></Button>
      </header>
      <form className="contract-share-body clause-link-form" onSubmit={insert}>
        {selection && contracts.status === "loading" && <p role="status">{t("loading")}</p>}
        {(contracts.status === "failed" || destination?.status === "failed") &&
          <p role="alert" className="identity-error">{t("loadFailed")}</p>}
        {projects && !projects.size && <p role="status">{t("none")}</p>}
        {selection && projects && projects.size > 0 && contracts.status === "loaded" && <>
          <div className="identity-input">
            <label htmlFor={`${id}-contract`}>{t("contract")}</label>
            <select id={`${id}-contract`} value={contract?.contractId ?? ""} required autoFocus
              onChange={event => chooseContract(contracts.value.find(item => item.contractId === event.target.value))}>
              <option value="" disabled>{t("chooseContract")}</option>
              {[...projects].map(([project, items]) => <optgroup key={project} label={items[0].project}>
                {items.map(item => <option key={item.contractId} value={item.contractId}>{item.title}</option>)}
              </optgroup>)}
            </select>
          </div>
          {contract && destination?.status === "loading" && <p role="status">{t("loadingClauses")}</p>}
          {contract && destination?.status === "loaded" && <>
            <div className="identity-input">
              <label htmlFor={`${id}-clause`}>{t("clause")}</label>
              <select id={`${id}-clause`} value={clause} required onChange={event => chooseClause(event.target.value)}>
                <option value="" disabled>{t("chooseClause")}</option>
                {destination.value.clauses.map(item => <option key={item.id} value={item.id}>{item.number}. {item.title}</option>)}
              </select>
            </div>
            <div className="identity-input">
              <label htmlFor={`${id}-relationship`}>{t("type")}</label>
              <select id={`${id}-relationship`} name="relationship" defaultValue="cross-reference">
                {(Object.keys(referenceRelationshipLabels) as ReferenceRelationship[]).map(relation =>
                  <option key={relation} value={relation}>{typeText(relation)}</option>)}
              </select>
            </div>
            <div className="identity-input">
              <label htmlFor={`${id}-wording`}>{t("wording")}</label>
              <input id={`${id}-wording`} value={wording} maxLength={referenceWordingLimit} required
                aria-describedby={`${id}-wording-help`} onChange={event => setWording(event.target.value)} />
              <p id={`${id}-wording-help`}>{t("wordingHelp")}</p>
            </div>
            <Button type="submit" disabled={saving}>{t("insert")}</Button>
          </>}
        </>}
        {message && <p role="alert" className="identity-error">{message}</p>}
      </form>
    </dialog>
  </>
}
