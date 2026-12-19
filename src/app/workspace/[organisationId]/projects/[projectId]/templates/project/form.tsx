// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState, useId, useState } from "react"
import { Button } from "@/components/ui/button"
import { draftingBriefFields } from "@/lib/drafting-brief"
import { projectTemplateHeadingLimit, projectTemplateHeadingRows, projectTemplateNameLimit, projectTemplateOutlineLimit,
  projectTemplateOutlineText, projectTemplatePurposeLimit, type ProjectTemplateHeadings, type ProjectTemplateOutline } from "@/lib/project-template-outlines"

export function TemplateOutlineForm({ action, sourceOutline, initial, indentation, submitLabel = "Save template outline" }: {
  sourceOutline?: ProjectTemplateHeadings
  initial?: ProjectTemplateOutline
  indentation: string
  submitLabel?: string
  action: (_previous: string | null, form: FormData) => Promise<string | null>
}) {
  const [message, submit, pending] = useActionState(action, null)
  const formId = useId()
  const [name, setName] = useState(initial?.name ?? "")
  const [purpose, setPurpose] = useState(initial?.purpose ?? "")
  const largeOutline = sourceOutline && sourceOutline.headings.length > projectTemplateHeadingLimit
  const proposed = initial ?? (largeOutline ? undefined : sourceOutline)
  const [headings, setHeadings] = useState(() => proposed ? projectTemplateOutlineText(proposed) : "")
  const [requiredFields, setRequiredFields] = useState(initial?.requiredFields ?? [])
  const [selected, setSelected] = useState<number[]>([])

  return <form className="identity-form" action={submit}>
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
          onClick={() => setHeadings(projectTemplateOutlineText(sourceOutline, selected))}>
          {headings ? "Replace outline with selected headings" : "Use selected headings"}
        </Button>
      </div>}
      <div className="identity-input">
        <label htmlFor={formId + "-headings"}>Clause headings, one per line</label>
        <textarea id={formId + "-headings"} name="headings" value={headings} onChange={event => setHeadings(event.target.value)}
          rows={5} required maxLength={projectTemplateOutlineLimit} aria-describedby={formId + "-indentation"} />
        <p id={formId + "-indentation"}>{indentation}</p>
      </div>
      <details className="space-y-2">
        <summary>Inputs to collect</summary>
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
      <Button type="submit">{pending ? "Saving…" : submitLabel}</Button>
    </fieldset>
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
