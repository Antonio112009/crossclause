// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState, useState } from "react"
import { Button } from "@/components/ui/button"
import { draftingBriefFields } from "@/lib/drafting-brief"
import { projectTemplateHeadingLimit, projectTemplateNameLimit, projectTemplateOutlineLimit, projectTemplatePurposeLimit } from "@/lib/project-template-outlines"

export function TemplateOutlineForm({ action, sourceHeadings }: {
  sourceHeadings?: string[]
  action: (_previous: string | null, form: FormData) => Promise<string | null>
}) {
  const [message, submit, pending] = useActionState(action, null)
  const [name, setName] = useState("")
  const [purpose, setPurpose] = useState("")
  const largeOutline = sourceHeadings && sourceHeadings.length > projectTemplateHeadingLimit
  const [headings, setHeadings] = useState(sourceHeadings && !largeOutline ? sourceHeadings.join("\n") : "")
  const [selected, setSelected] = useState<number[]>([])

  return <form className="identity-form" action={submit}>
    <fieldset disabled={pending}>
      <div className="identity-input">
        <label htmlFor="outline-name">Template name</label>
        <input id="outline-name" name="name" value={name} onChange={event => setName(event.target.value)}
          required maxLength={projectTemplateNameLimit} />
      </div>
      <div className="identity-input">
        <label htmlFor="outline-purpose">Purpose</label>
        <textarea id="outline-purpose" name="purpose" value={purpose} onChange={event => setPurpose(event.target.value)}
          rows={2} maxLength={projectTemplatePurposeLimit} />
      </div>
      {largeOutline && <div className="outline-source-choices" role="group" aria-labelledby="outline-source-title">
        <p id="outline-source-title">Choose up to {projectTemplateHeadingLimit} saved headings</p>
        <ul>{sourceHeadings.map((heading, index) => {
          const included = selected.includes(index)
          return <li key={index}><label>
            <input type="checkbox" checked={included} disabled={selected.length >= projectTemplateHeadingLimit && !included}
              onChange={() => setSelected(previous => previous.includes(index) ? previous.filter(item => item !== index) : [...previous, index])} />
            {index + 1}. {heading}
          </label></li>
        })}</ul>
        <Button type="button" variant="outline" disabled={!selected.length}
          onClick={() => setHeadings(sourceHeadings.filter((_, index) => selected.includes(index)).join("\n"))}>
          {headings ? "Replace outline with selected headings" : "Use selected headings"}
        </Button>
      </div>}
      <div className="identity-input">
        <label htmlFor="outline-headings">Clause headings, one per line</label>
        <textarea id="outline-headings" name="headings" value={headings} onChange={event => setHeadings(event.target.value)}
          rows={5} required maxLength={projectTemplateOutlineLimit} />
      </div>
      <details className="space-y-2">
        <summary>Inputs to collect</summary>
        <div className="space-y-2" role="group" aria-label="Drafting brief inputs">
          {draftingBriefFields.map(({ name, label }) => <label key={name} className="flex items-center gap-2">
            <input type="checkbox" name="requiredField" value={name} className="size-4" style={{ minHeight: 0, padding: 0 }} />
            {label}
          </label>)}
        </div>
      </details>
      {message && <p className="identity-error" role="alert">{message}</p>}
      <Button type="submit">{pending ? "Saving…" : "Save template outline"}</Button>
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
