// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { clauseOutline } from "@/lib/clause-hierarchy"
import { Fragment, useEffect, useId, useRef, useState, type FormEvent, type Ref } from "react"
import type { Editor } from "@tiptap/react"
import { closeHistory } from "@tiptap/pm/history"
import type { Node as ProseMirrorNode } from "@tiptap/pm/model"
import { Braces, X } from "lucide-react"
import { useTranslations } from "next-intl"
import { Button } from "@/components/ui/button"
import { clauseAt, draftFromEditor, targetTitle, type ClauseId, type OrderedDraft } from "@/lib/contract"
import { readTextVariable, textVariables, variableNameLimit, variableValueLimit, type TextVariable, type TextVariableSources } from "@/lib/text-variables"
import type { PartyNameOption } from "@/app/workspace/[organisationId]/projects/[projectId]/contracts/[contractId]/settings/party-names/route"
import type { TransactionTermOption } from "@/app/workspace/[organisationId]/projects/[projectId]/contracts/[contractId]/settings/transaction-terms/route"
import type { ProjectClientNameOption } from "@/server/clients"
import type { CompanyVariableOption } from "@/server/company-profile"
import type { SnapshotLabelOption } from "@/server/snapshot-display-labels"

type Cursor = { doc: ProseMirrorNode; draft: OrderedDraft; position: number; variables: Map<string, TextVariable> }

function variableUses(doc: ProseMirrorNode, field: string) {
  const uses = new Map<ClauseId, number>()
  doc.descendants((node, at) => {
    if (node.type.name !== "textVariable" || node.attrs.id !== field) return
    const clause = clauseAt(doc.resolve(at))
    if (clause) uses.set(clause, (uses.get(clause) ?? 0) + 1)
  })
  return uses
}

type TextValueOption = { id: string; description: string; value: string }
type TextValueOptions = { status: "idle" | "loading" | "failed" } | { status: "loaded"; options: TextValueOption[] }

function TextValuePicker({ href, source, onChoose }: {
  href: string; source: keyof TextVariableSources; onChoose: (option: TextValueOption) => void
}) {
  const t = useTranslations("textVariables")
  const id = useId()
  const request = useRef<AbortController | null>(null)
  const [state, setState] = useState<TextValueOptions>({ status: "idle" })
  const [selected, setSelected] = useState("")
  useEffect(() => () => request.current?.abort(), [])

  async function load() {
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    setState({ status: "loading" })
    try {
      const response = await fetch(href, { signal: controller.signal, redirect: "error" })
      if (!response.ok) throw Error("Text values unavailable")
      const data = await response.json()
      let options: TextValueOption[]
      switch (source) {
        case "companyDetails":
          options = (data as CompanyVariableOption[]).map(({ field, value, version }) => ({
            id: field, value, description: t("companyDetails.option", { field: t(`companyDetails.${field}`), value, version }),
          }))
          break
        case "companyPaymentTerms":
          options = (data as CompanyVariableOption[]).map(({ field, value, version }) => ({
            id: field, value, description: t("companyPaymentTerms.option", { version }),
          }))
          break
        case "partyNames":
        case "transactionTerms":
          options = (data as (PartyNameOption | TransactionTermOption)[]).map(({ field, value, revision }) => ({
            id: field, value, description: t(`${source}.option`, { field: t(`${source}.${field}`), value, revision }),
          }))
          break
        case "snapshotLabels":
          options = (data as SnapshotLabelOption[]).map(({ id, label, revision }) => ({
            id, value: label, description: t("snapshotLabels.option", { label, revision }),
          }))
          break
        case "projectClientNames":
          options = (data as ProjectClientNameOption[]).map(({ id, value, version }) => ({
            id, value, description: t("projectClientNames.option", { value, version }),
          }))
          break
      }
      if (!controller.signal.aborted) setState({ status: "loaded", options })
    } catch {
      if (!controller.signal.aborted) setState({ status: "failed" })
    }
  }

  if (state.status !== "loaded") return <>
    <Button type="button" variant="outline" disabled={state.status === "loading"} onClick={load}>{t(`${source}.load`)}</Button>
    {state.status === "loading" && <p role="status">{t(`${source}.loading`)}</p>}
    {state.status === "failed" && <p role="alert" className="identity-error">{t(`${source}.failed`)}</p>}
  </>
  if (!state.options.length) return <p role="status">{t(`${source}.empty`)}</p>

  return <div className="identity-input">
    <label htmlFor={id}>{t(`${source}.source`)}</label>
    <select id={id} value={selected} aria-describedby={id + "-help"} onChange={event => {
      const choice = event.target.value
      setSelected(choice)
      const option = state.options.find(item => item.id === choice)
      if (option) onChoose(option)
    }}>
      <option value="">{t(`${source}.choose`)}</option>
      {state.options.map(option => <option key={option.id} value={option.id}>
        {option.description}
      </option>)}
    </select>
    <p id={id + "-help"}>{t("labelHelp")}</p>
  </div>
}

export function TextVariableDialog({ editor, triggerRef, variableSources }: {
  editor: Editor; triggerRef?: Ref<HTMLButtonElement>; variableSources?: TextVariableSources
}) {
  const t = useTranslations("textVariables")
  const dialog = useRef<HTMLDialogElement>(null)
  const [cursor, setCursor] = useState<Cursor | null>(null)
  const [shown, setShown] = useState(false)
  const [existingId, setExistingId] = useState("")
  const [candidate, setCandidate] = useState<{ value: string; source?: string }>({ value: "" })
  const [message, setMessage] = useState("")
  const id = useId()
  const existing = cursor?.variables.get(existingId)
  const uses = cursor && existing ? Array.from(variableUses(cursor.doc, existing.id)) : []
  const outline = cursor && existing ? clauseOutline(cursor.draft) : null
  const changed = Boolean(existing && candidate.value.trim() !== existing.value)

  function useSource(option: TextValueOption) {
    setCandidate({ value: option.value, source: option.description })
  }

  useEffect(() => {
    if (shown && dialog.current && !dialog.current.open) dialog.current.showModal()
  }, [shown])

  function show() {
    if (!editor.isEditable) return
    const { doc, selection } = editor.state
    const canInsert = selection.empty && selection.$from.parent.inlineContent
    setExistingId("")
    setCandidate({ value: "" })
    setCursor(canInsert ? { doc, draft: draftFromEditor(doc), position: selection.from, variables: textVariables(doc) } : null)
    setMessage(canInsert ? "" : t("cursor"))
    setShown(true)
  }

  function insert(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (changed || !cursor || !currentDocument(cursor)) return
    const form = new FormData(event.currentTarget)
    const field = existing ?? readTextVariable({ id: crypto.randomUUID(), name: form.get("name"), value: form.get("value") })
    if (!field) {
      setMessage(t("invalidField"))
      return
    }
    if (!existing && [...cursor.variables.values()].some(variable =>
      variable.name.toLocaleLowerCase("en-GB") === field.name.toLocaleLowerCase("en-GB"))) {
      setMessage(t("duplicate"))
      return
    }

    editor.chain().command(({ tr }) => { closeHistory(tr); return true })
      .insertContentAt(cursor.position, { type: "textVariable", attrs: field }).run()
    if (editor.state.doc.eq(cursor.doc)) {
      setMessage(t("insertFailed"))
      return
    }
    finish()
  }

  function currentDocument(selection: Cursor) {
    if (editor.isEditable && selection.doc.eq(editor.state.doc)) return true
    setMessage(t("reopen"))
    return false
  }

  function finish() {
    editor.view.dispatch(closeHistory(editor.state.tr))
    dialog.current?.close()
    if (!editor.isDestroyed) editor.view.focus()
  }

  function update() {
    if (!cursor || !existing || !currentDocument(cursor)) return
    const field = readTextVariable({ ...existing, value: candidate.value })
    if (!field) {
      setMessage(t("invalidValue"))
      return
    }
    if (existing.value === field.value) return
    const transaction = closeHistory(editor.state.tr)
    editor.state.doc.descendants((node, position) => {
      if (node.type.name === "textVariable" && node.attrs.id === field.id) transaction.setNodeAttribute(position, "value", field.value)
    })
    editor.view.dispatch(transaction)
    finish()
  }

  return <>
    <Button ref={triggerRef} size="icon-sm" variant="ghost" type="button" aria-label={t("title")}
      title={t("title")} aria-haspopup="dialog" onClick={show}><Braces aria-hidden="true" /></Button>
    <dialog aria-labelledby={id + "-title"} className="snapshot-dialog contract-share-dialog" ref={dialog}
      onClose={() => {
        setShown(false)
        setCursor(null)
      }} onKeyDown={event => { if (event.key === "Escape") event.stopPropagation() }}>
      <header className="snapshot-header">
        <h2 id={id + "-title"}>{t("title")}</h2>
        <Button size="icon-sm" variant="ghost" type="button" aria-label={t("close")}
          onClick={() => dialog.current?.close()}><X aria-hidden="true" /></Button>
      </header>
      <form className="contract-share-body clause-link-form" onSubmit={insert}>
        {cursor && <>
          {cursor.variables.size > 0 && <div className="identity-input">
            <label htmlFor={id + "-existing"}>{t("variable")}</label>
            <select id={id + "-existing"} value={existingId} onChange={event => {
              const selected = event.target.value
              setExistingId(selected)
              setCandidate({ value: cursor.variables.get(selected)?.value ?? "" })
              setMessage("")
            }} autoFocus>
              <option value="">{t("newVariable")}</option>
              {[...cursor.variables.values()].map(field => <option key={field.id} value={field.id}>{field.name}</option>)}
            </select>
          </div>}
          {existing ? <>
            <p>{t("currentValue", { value: existing.value })}</p>
            <div className="identity-input">
              <label htmlFor={id + "-new-value"}>{t("newValue")}</label>
              <input id={id + "-new-value"} value={candidate.value} maxLength={variableValueLimit}
                onChange={event => setCandidate({ ...candidate, value: event.target.value })} />
            </div>
            {candidate.source && <p>{t("selectedSource", { source: candidate.source })}</p>}
            <ul className="discussion-history" aria-label={t("currentUses")}>
              {uses.map(([clause, count]) => <li key={clause}>
                {outline?.get(clause)?.number}. {targetTitle(clause, cursor.draft.clauses)}
                {count > 1 && t("useCount", { count })}
              </li>)}
            </ul>
          </> : <>
            <div className="identity-input">
              <label htmlFor={id + "-name"}>{t("name")}</label>
              <input id={id + "-name"} name="name" maxLength={variableNameLimit} required autoFocus={!cursor.variables.size} />
            </div>
            <div className="identity-input">
              <label htmlFor={id + "-value"}>{t("value")}</label>
              <input id={id + "-value"} name="value" value={candidate.value} maxLength={variableValueLimit} required
                onChange={event => setCandidate({ ...candidate, value: event.target.value })} />
            </div>
          </>}
          <Fragment key={existingId}>
            {variableSources?.snapshotLabels && <TextValuePicker href={variableSources.snapshotLabels} source="snapshotLabels" onChoose={useSource} />}
            {variableSources?.companyDetails && <TextValuePicker href={variableSources.companyDetails} source="companyDetails" onChoose={useSource} />}
            {variableSources?.companyPaymentTerms && <TextValuePicker href={variableSources.companyPaymentTerms}
              source="companyPaymentTerms" onChoose={useSource} />}
            {variableSources?.projectClientNames && <TextValuePicker href={variableSources.projectClientNames}
              source="projectClientNames" onChoose={useSource} />}
            {variableSources?.partyNames && <TextValuePicker href={variableSources.partyNames} source="partyNames" onChoose={useSource} />}
            {variableSources?.transactionTerms && <TextValuePicker href={variableSources.transactionTerms}
              source="transactionTerms" onChoose={useSource} />}
          </Fragment>
          {changed && <Button type="button" onClick={update}>{t("update")}</Button>}
          <Button type="submit" disabled={changed}>{t("insert")}</Button>
        </>}
        {message && <p className="identity-error" role="alert">{message}</p>}
      </form>
    </dialog>
  </>
}
