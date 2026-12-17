// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState, useState } from "react"
import { Button } from "@/components/ui/button"
import { projectTemplateNameLimit, projectTemplateOutlineLimit, projectTemplatePurposeLimit } from "@/lib/project-template-outlines"

export function TemplateOutlineForm({ action }: {
  action: (_previous: string | null, form: FormData) => Promise<string | null>
}) {
  const [message, submit, pending] = useActionState(action, null)
  const [name, setName] = useState("")
  const [purpose, setPurpose] = useState("")
  const [headings, setHeadings] = useState("")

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
      <div className="identity-input">
        <label htmlFor="outline-headings">Clause headings, one per line</label>
        <textarea id="outline-headings" name="headings" value={headings} onChange={event => setHeadings(event.target.value)}
          rows={5} required maxLength={projectTemplateOutlineLimit} />
      </div>
      {message && <p className="identity-error" role="alert">{message}</p>}
      <Button type="submit">{pending ? "Saving…" : "Save template outline"}</Button>
    </fieldset>
  </form>
}
