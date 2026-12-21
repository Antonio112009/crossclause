// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState, useEffect, useId, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { draftingBriefFields } from "@/lib/drafting-brief"
import { parseProjectTemplateHeadings, parseProjectTemplateOutlineForm, projectTemplateClauseTextLimit, projectTemplateDraftingFields, projectTemplateHeadingLimit, projectTemplateHeadingRows, projectTemplateNameLimit, projectTemplateOutlineLimit,
  projectTemplateOutlineText, projectTemplatePurposeLimit, type ProjectTemplateHeadings, type ProjectTemplateOutline } from "@/lib/project-template-outlines"

import { ProjectOutlineSummary, type ProjectOutlineLabels } from "./outline-summary"

type DraftPreview = { status: "closed" | "invalid" | "changed" } | { status: "ready"; outline: ProjectTemplateOutline }

function wordingKey({ number, heading }: { number: string; heading: string }) {
  return `${number}:${heading}`
}

export function TemplateOutlineForm({ action, sourceOutline, initial, indentation, requiredSectionLabels, outlineLabels, previewLabels, wordingLabels, submitLabel = "Save template outline" }: {
  sourceOutline?: ProjectTemplateHeadings
  initial?: ProjectTemplateOutline
  indentation: string
  requiredSectionLabels: { title: string; instruction: string }
  outlineLabels: ProjectOutlineLabels
  previewLabels: { show: string; title: string; invalid: string; changed: string }
  wordingLabels: { title: string; instruction: string; detached: string }
  submitLabel?: string
  action: (_previous: string | null, form: FormData) => Promise<string | null>
}) {
  const [message, submit, pending] = useActionState(action, null)
  const formId = useId()
  const previewId = formId + "-preview"
  const previewRegion = useRef<HTMLElement>(null)
  const [preview, setPreview] = useState<DraftPreview>({ status: "closed" })
  const [name, setName] = useState(initial?.name ?? "")
  const [purpose, setPurpose] = useState(initial?.purpose ?? "")
  const [draftingDefaults, setDraftingDefaults] = useState(initial?.draftingDefaults ?? {})
  const largeOutline = sourceOutline && sourceOutline.headings.length > projectTemplateHeadingLimit
  const proposed = initial ?? (largeOutline ? undefined : sourceOutline)
  const [headings, setHeadings] = useState(() => proposed ? projectTemplateOutlineText(proposed) : "")
  const [requiredFields, setRequiredFields] = useState(initial?.requiredFields ?? [])
  const [selected, setSelected] = useState<number[]>([])

  const outline = parseProjectTemplateHeadings(headings)
  const rows = outline ? projectTemplateHeadingRows(outline) : []
  const [required, setRequired] = useState(() => new Map(
    (initial?.requiredSections ?? []).map(position => {
      const row = rows[position - 1]
      return [row.number, row.heading] as const
    }),
  ))

  const [wording, setWording] = useState(() => new Map(
    rows.map((row, index) => [wordingKey(row), initial?.clauseTexts?.[index] ?? ""]),
  ))
  const currentKeys = new Set(rows.map(wordingKey))
  const detachedWording = [...wording].some(([key, text]) => text.trim() && !currentKeys.has(key))

  function changeHeadings(value: string) {
    const next = parseProjectTemplateHeadings(value)
    if (next) setRequired(previous => new Map(projectTemplateHeadingRows(next).flatMap(({ number, heading }) =>
      previous.get(number) === heading ? [[number, heading] as const] : [])))
    setHeadings(value)
  }

  useEffect(() => {
    if (preview.status === "ready") previewRegion.current?.focus()
  }, [preview])

  function invalidatePreview() {
    setPreview(current => current.status === "ready" || current.status === "invalid" ? { status: "changed" } : current)
  }

  function showPreview(form: HTMLFormElement | null) {
    if (!form) return
    const requested = parseProjectTemplateOutlineForm(new FormData(form))
    setPreview(requested ? { status: "ready", outline: requested } : { status: "invalid" })
  }

  return <form className="identity-form" action={submit} onChange={invalidatePreview}>
    <fieldset disabled={pending}>
      <div className="identity-input">
        <label htmlFor={formId + "-name"}>Template name</label>
        <input id={formId + "-name"} name="name" value={name} onChange={event => setName(event.target.value)}
          required maxLength={projectTemplateNameLimit} />
      </div>
      <div className="identity-input">
        <label htmlFor={formId + "-purpose"}>Purpose</label>
        <textarea id={formId + "-purpose"} name="purpose" value={purpose} onChange={event => setPurpose(event.target.value)}
          rows={2} maxLength={projectTemplatePurposeLimit} />
      </div>
      {projectTemplateDraftingFields.map(({ name: field, limit }) => <div key={field} className="identity-input">
        <label htmlFor={formId + "-" + field}>{outlineLabels.defaultFields[field]}</label>
        <input id={formId + "-" + field} name={field} value={draftingDefaults[field] ?? ""} maxLength={limit}
          onChange={event => {
            const value = event.target.value
            setDraftingDefaults(previous => ({ ...previous, [field]: value }))
          }} />
      </div>)}
      {largeOutline && sourceOutline && <div className="outline-source-choices" role="group" aria-labelledby={formId + "-source-title"}>
        <p id={formId + "-source-title"}>Choose up to {projectTemplateHeadingLimit} saved headings</p>
        <ul>{projectTemplateHeadingRows(sourceOutline).map(({ heading, depth, number }, index) => {
          const included = selected.includes(index)
          return <li key={number} style={depth ? { marginInlineStart: Math.min(depth, 6) * 12 } : undefined}><label>
            <input type="checkbox" checked={included} disabled={selected.length >= projectTemplateHeadingLimit && !included}
              onChange={() => setSelected(previous => previous.includes(index) ? previous.filter(item => item !== index) : [...previous, index])} />
            {number}. {heading}
          </label></li>
        })}</ul>
        <Button type="button" variant="outline" disabled={!selected.length}
          onClick={() => {
            changeHeadings(projectTemplateOutlineText(sourceOutline, selected))
            invalidatePreview()
          }}>
          {headings ? "Replace outline with selected headings" : "Use selected headings"}
        </Button>
      </div>}
      <div className="identity-input">
        <label htmlFor={formId + "-headings"}>Clause headings, one per line</label>
        <textarea id={formId + "-headings"} name="headings" value={headings} onChange={event => changeHeadings(event.target.value)}
          rows={5} required maxLength={projectTemplateOutlineLimit} aria-describedby={formId + "-indentation"} />
        <p id={formId + "-indentation"}>{indentation}</p>
      </div>
      {rows.length > 0 && <details className="space-y-2">
        <summary>{wordingLabels.title}</summary>
        <p>{wordingLabels.instruction}</p>
        <div className="space-y-2" role="group" aria-label={wordingLabels.title}>
          {rows.map((row, index) => {
            const key = wordingKey(row)
            const id = formId + "-wording-" + index
            return <div key={key} className="identity-input">
              <label htmlFor={id}>{row.number}. {row.heading}</label>
              <textarea id={id} name="clauseText" value={wording.get(key) ?? ""} rows={3} maxLength={projectTemplateClauseTextLimit}
                onChange={event => {
                  const value = event.target.value
                  setWording(current => new Map(current).set(key, value))
                }} />
            </div>
          })}
        </div>
      </details>}
      {detachedWording && <p role="status">{wordingLabels.detached}</p>}
      {rows.length > 0 && <details className="space-y-2">
        <summary>{requiredSectionLabels.title}</summary>
        <p>{requiredSectionLabels.instruction}</p>
        <div className="space-y-2" role="group" aria-label={requiredSectionLabels.title}>
          {rows.map(({ number, heading, depth }, index) => <label key={number} className="flex items-center gap-2"
            style={depth ? { marginInlineStart: Math.min(depth, 6) * 12 } : undefined}>
            <input type="checkbox" name="requiredSection" value={index + 1} className="size-4" style={{ minHeight: 0, padding: 0 }}
              checked={required.get(number) === heading}
              onChange={event => {
                const checked = event.target.checked
                setRequired(previous => {
                  const next = new Map(previous)
                  if (checked) next.set(number, heading)
                  else next.delete(number)
                  return next
                })
              }} />
            {number}. {heading}
          </label>)}
        </div>
      </details>}
      <details className="space-y-2">
        <summary>{outlineLabels.inputs}</summary>
        <div className="space-y-2" role="group" aria-label="Drafting brief inputs">
          {draftingBriefFields.map(({ name, label }) => <label key={name} className="flex items-center gap-2">
            <input type="checkbox" name="requiredField" value={name} className="size-4" style={{ minHeight: 0, padding: 0 }}
              checked={requiredFields.includes(name)}
              onChange={event => {
                const checked = event.target.checked
                setRequiredFields(previous => checked ? [...previous, name] : previous.filter(field => field !== name))
              }} />
            {label}
          </label>)}
        </div>
      </details>
      {message && <p className="identity-error" role="alert">{message}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" aria-controls={previewId}
          onClick={event => showPreview(event.currentTarget.form)}>{previewLabels.show}</Button>
        <Button type="submit">{pending ? "Saving…" : submitLabel}</Button>
      </div>
    </fieldset>
    <div id={previewId}>
      {preview.status === "invalid" && <p className="identity-error" role="alert">{previewLabels.invalid}</p>}
      {preview.status === "changed" && <p role="status">{previewLabels.changed}</p>}
      {preview.status === "ready" && <section className="identity-card" tabIndex={-1} ref={previewRegion}
        aria-labelledby={previewId + "-title"}>
        <header><h2 id={previewId + "-title"}>{previewLabels.title}</h2><p>{preview.outline.name}</p></header>
        <ProjectOutlineSummary outline={preview.outline} labels={outlineLabels} idPrefix={previewId} />
      </section>}
    </div>
  </form>
}

export function TemplateAvailabilityForm({ action, withdrawn }: {
  action: (_previous: string | null) => Promise<string | null>
  withdrawn: boolean
}) {
  const [message, submit, pending] = useActionState(action, null)
  return <form className="identity-form" action={submit}>
    {message && <p className="identity-error" role="alert">{message}</p>}
    <Button type="submit" variant="outline" disabled={pending}>
      {pending ? "Saving…" : withdrawn ? "Restore this version" : "Withdraw this version"}
    </Button>
  </form>
}
