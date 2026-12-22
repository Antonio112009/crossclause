// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useTranslations } from "next-intl"
import { useActionState, useId, useState } from "react"
import { Button } from "@/components/ui/button"
import { draftingBriefFields } from "@/lib/drafting-brief"
import { parseProjectTemplateHeadings, projectTemplateClauseTextLimit, projectTemplateDraftingFields, projectTemplateHeadingLimit, projectTemplateHeadingRows, projectTemplateNameLimit, projectTemplateOutlineLimit,
  projectTemplateOutlineText, projectTemplatePurposeLimit, type ProjectTemplateDraftingField, type ProjectTemplateHeadings, type ProjectTemplateOutline } from "@/lib/project-template-outlines"

function wordingKey({ number, heading }: { number: string; heading: string }) {
  return `${number}:${heading}`
}

export function TemplateOutlineForm({ action, sourceOutline, initial, indentation, requiredSectionLabels, draftingDefaultLabels, wordingLabels, submitLabel }: {
  sourceOutline?: ProjectTemplateHeadings
  initial?: ProjectTemplateOutline
  indentation: string
  requiredSectionLabels: { title: string; instruction: string }
  draftingDefaultLabels: Record<ProjectTemplateDraftingField, string>
  wordingLabels: { title: string; instruction: string; detached: string }
  submitLabel?: string
  action: (_previous: string | null, form: FormData) => Promise<string | null>
}) {
  const [message, submit, pending] = useActionState(action, null)
  const t = useTranslations("projectTemplates")
  const brief = useTranslations("draftingBrief.fields")
  const formId = useId()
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

  return <form className="identity-form" action={submit}>
    <fieldset disabled={pending}>
      <div className="identity-input">
        <label htmlFor={formId + "-name"}>{t("name")}</label>
        <input id={formId + "-name"} name="name" value={name} onChange={event => setName(event.target.value)}
          required maxLength={projectTemplateNameLimit} />
      </div>
      <div className="identity-input">
        <label htmlFor={formId + "-purpose"}>{t("purpose")}</label>
        <textarea id={formId + "-purpose"} name="purpose" value={purpose} onChange={event => setPurpose(event.target.value)}
          rows={2} maxLength={projectTemplatePurposeLimit} />
      </div>
      {projectTemplateDraftingFields.map(({ name: field, limit }) => <div key={field} className="identity-input">
        <label htmlFor={formId + "-" + field}>{draftingDefaultLabels[field]}</label>
        <input id={formId + "-" + field} name={field} value={draftingDefaults[field] ?? ""} maxLength={limit}
          onChange={event => {
            const value = event.target.value
            setDraftingDefaults(previous => ({ ...previous, [field]: value }))
          }} />
      </div>)}
      {largeOutline && sourceOutline && <div className="outline-source-choices" role="group" aria-labelledby={formId + "-source-title"}>
        <p id={formId + "-source-title"}>{t("chooseHeadings", { count: projectTemplateHeadingLimit })}</p>
        <ul>{projectTemplateHeadingRows(sourceOutline).map(({ heading, depth, number }, index) => {
          const included = selected.includes(index)
          return <li key={number} style={depth ? { marginInlineStart: Math.min(depth, 6) * 12 } : undefined}><label>
            <input type="checkbox" checked={included} disabled={selected.length >= projectTemplateHeadingLimit && !included}
              onChange={() => setSelected(previous => previous.includes(index) ? previous.filter(item => item !== index) : [...previous, index])} />
            {number}. {heading}
          </label></li>
        })}</ul>
        <Button type="button" variant="outline" disabled={!selected.length}
          onClick={() => changeHeadings(projectTemplateOutlineText(sourceOutline, selected))}>
          {t(headings ? "replaceHeadings" : "useHeadings")}
        </Button>
      </div>}
      <div className="identity-input">
        <label htmlFor={formId + "-headings"}>{t("headings")}</label>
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
        <summary>{t("inputs")}</summary>
        <div className="space-y-2" role="group" aria-label={t("briefInputs")}>
          {draftingBriefFields.map(({ name }) => <label key={name} className="flex items-center gap-2">
            <input type="checkbox" name="requiredField" value={name} className="size-4" style={{ minHeight: 0, padding: 0 }}
              checked={requiredFields.includes(name)}
              onChange={event => {
                const checked = event.target.checked
                setRequiredFields(previous => checked ? [...previous, name] : previous.filter(field => field !== name))
              }} />
            {brief(name)}
          </label>)}
        </div>
      </details>
      {message && <p className="identity-error" role="alert">{message}</p>}
      <Button type="submit">{pending ? t("saving") : submitLabel ?? t("save")}</Button>
    </fieldset>
  </form>
}

export function TemplateAvailabilityForm({ action, withdrawn }: {
  action: (_previous: string | null) => Promise<string | null>
  withdrawn: boolean
}) {
  const t = useTranslations("projectTemplates")
  const [message, submit, pending] = useActionState(action, null)
  return <form className="identity-form" action={submit}>
    {message && <p className="identity-error" role="alert">{message}</p>}
    <Button type="submit" variant="outline" disabled={pending}>
      {t(pending ? "saving" : withdrawn ? "restore" : "withdraw")}
    </Button>
  </form>
}
