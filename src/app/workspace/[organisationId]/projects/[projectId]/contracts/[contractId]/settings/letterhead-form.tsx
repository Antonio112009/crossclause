// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState, useState } from "react"
import { Button } from "@/components/ui/button"
import type { RevisionLetterhead } from "@/lib/letterheads"

function optionKey(letterhead: RevisionLetterhead | null) {
  return letterhead ? letterhead.id + ":" + letterhead.version : "plain"
}

export function LetterheadForm({ selected, letterheads, action, previewHref, revision }: {
  selected: RevisionLetterhead | null; letterheads: RevisionLetterhead[]
  previewHref: string; revision: number
  action: (_previous: string | null, form: FormData) => Promise<string | null>
}) {
  const [message, submit, pending] = useActionState(action, null)
  const original = optionKey(selected)
  const [choice, setChoice] = useState(original)
  const [previewOpen, setPreviewOpen] = useState(false)
  const choices = selected && !letterheads.some(item => optionKey(item) === original)
    ? [selected, ...letterheads] : letterheads
  const chosen = choices.find(item => optionKey(item) === choice)
  const layoutHref = previewHref + "?" + new URLSearchParams({ revision: String(revision), layout: choice })

  return <div className="letterhead-designer">
    <form className="identity-form" action={submit}>
      <div className="identity-input">
        <label htmlFor="client-letterhead">Letterhead</label>
        <select id="client-letterhead" name="letterhead" value={choice}
          onChange={event => setChoice(event.target.value)} disabled={pending}>
          <option value="plain">Plain</option>
          {choices.map(item => <option key={optionKey(item)} value={optionKey(item)}>
            {item.name} · Version {item.version}
          </option>)}
        </select>
      </div>
      <div className="drafting-decision-actions">
        <Button type="button" variant="outline" aria-expanded={previewOpen} aria-controls="contract-letterhead-preview"
          onClick={() => setPreviewOpen(open => !open)}>{previewOpen ? "Close layout preview" : "Preview layout"}</Button>
        <Button type="submit" disabled={pending || choice === original}>{pending ? "Saving…" : "Apply layout"}</Button>
      </div>
      {message && <p className="identity-error" role="alert">{message}</p>}
    </form>
    <section id="contract-letterhead-preview" aria-labelledby="contract-preview-title" className="letterhead-sample" hidden={!previewOpen}>
      <header><h3 id="contract-preview-title">{chosen ? chosen.name + " · Version " + chosen.version : "Plain layout"}</h3></header>
      {previewOpen && <iframe title="Contract layout preview" sandbox="allow-same-origin" src={layoutHref} />}
    </section>
  </div>
}
