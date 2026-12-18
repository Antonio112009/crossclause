// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState, useState } from "react"
import { Button } from "@/components/ui/button"
import type { ClientDraft } from "@/lib/contract"
import {
  letterheadFooterLimit, letterheadHeadingLimit, letterheadNameLimit, letterheadPaper, letterheadTypefaces, parseLetterhead, type LetterheadDetails, type LetterheadWatermark,
} from "@/lib/letterheads"
import { renderPrintDocument } from "@/lib/print-document"

const sample: ClientDraft = {
  title: "Sample services agreement",
  supplier: "Example Studio",
  client: "Sample Works",
  clauses: [{
    id: "services",
    heading: "1. Services",
    blocks: [{ kind: "paragraph", content: [
      { kind: "text", text: "The services and deliverables are described in ", marks: [] },
      { kind: "reference", label: "clause 2", target: "payment" },
      { kind: "text", text: ".", marks: [] },
    ] }],
  }, {
    id: "payment",
    heading: "2. Deliverables",
    blocks: [{ kind: "paragraph", content: [
      { kind: "text", text: "The supplier will provide an initial report in the agreed format.", marks: [] },
      { kind: "footnote", text: "An example client-facing footnote." },
    ] }],
  }],
}

type SaveLetterhead = (_previous: string | null, form: FormData) => Promise<string | null>
type LetterheadForm = Omit<LetterheadDetails, "margin" | "cover" | "footer" | "watermark"> & {
  margin: string; cover: boolean; footer: string; watermark: LetterheadWatermark
}
type LetterheadEdits = { values: LetterheadForm; previous: LetterheadForm[]; field?: keyof LetterheadForm }

export function LetterheadDesigner({ initial, action, editing, undoLabel, watermarkLabel, watermarks }: {
  initial: LetterheadDetails; action?: SaveLetterhead; editing: boolean; undoLabel: string
  watermarkLabel: string; watermarks: Record<LetterheadWatermark, string>
}) {
  const saved: LetterheadForm = { ...initial, margin: String(initial.margin), cover: Boolean(initial.cover),
    footer: initial.footer ?? "", watermark: initial.watermark ?? "none" }
  const [edits, setEdits] = useState<LetterheadEdits>({ values: saved, previous: [] })
  const [message, submit, pending] = useActionState(action ?? (async () => null), null)
  const { values } = edits
  const style = parseLetterhead({ ...values, name: "Sample" })
  const changed = Object.entries(values).some(([key, value]) => saved[key as keyof LetterheadForm] !== value)

  function field<K extends keyof LetterheadForm>(key: K, value: LetterheadForm[K]) {
    setEdits(current => {
      if (current.values[key] === value) return current
      return {
        values: { ...current.values, [key]: value },
        previous: current.field === key ? current.previous : [...current.previous, current.values],
        field: key,
      }
    })
  }

  function undo() {
    setEdits(current => {
      const previous = current.previous.at(-1)
      return previous ? { values: previous, previous: current.previous.slice(0, -1) } : current
    })
  }

  function reset() {
    setEdits({ values: saved, previous: [] })
  }

  return <div className="letterhead-designer">
    <form className="identity-card identity-form letterhead-controls" action={submit}
      onBlur={() => setEdits(current => current.field ? { ...current, field: undefined } : current)}>
      <fieldset disabled={!action || pending}>
        <legend>Page settings</legend>
        <div className="identity-input">
          <label htmlFor="letterhead-name">Letterhead name</label>
          <input id="letterhead-name" name="name" required maxLength={letterheadNameLimit}
            value={values.name} onChange={event => field("name", event.target.value)} />
        </div>
        <div className="identity-input">
          <label htmlFor="letterhead-paper">Paper size</label>
          <select id="letterhead-paper" name="paper" value={values.paper}
            onChange={event => field("paper", event.target.value as LetterheadDetails["paper"])}>
            {Object.entries(letterheadPaper).map(([id, option]) => <option key={id} value={id}>{option.label}</option>)}
          </select>
        </div>
        <div className="identity-input">
          <label htmlFor="letterhead-margin">Margins (mm)</label>
          <input id="letterhead-margin" name="margin" type="number" required min={15} max={35} step={1} value={values.margin}
            onChange={event => field("margin", event.target.value)} />
        </div>
        <div className="identity-input">
          <label htmlFor="letterhead-typeface">Typeface</label>
          <select id="letterhead-typeface" name="typeface" value={values.typeface}
            onChange={event => field("typeface", event.target.value as LetterheadDetails["typeface"])}>
            {Object.entries(letterheadTypefaces).map(([id, option]) => <option key={id} value={id}>{option.label}</option>)}
          </select>
        </div>
        <div className="identity-input">
          <label htmlFor="letterhead-colour">Heading colour</label>
          <input id="letterhead-colour" name="colour" type="color" value={values.colour}
            onChange={event => field("colour", event.target.value)} />
        </div>
        <div className="identity-input">
          <label htmlFor="letterhead-heading">First-page heading line</label>
          <input id="letterhead-heading" name="heading" maxLength={letterheadHeadingLimit}
            value={values.heading} onChange={event => field("heading", event.target.value)} />
        </div>
        <div className="identity-input">
          <label htmlFor="letterhead-footer">Footer line</label>
          <input id="letterhead-footer" name="footer" maxLength={letterheadFooterLimit}
            value={values.footer} onChange={event => field("footer", event.target.value)} />
        </div>
        <div className="identity-input">
          <label htmlFor="letterhead-watermark">{watermarkLabel}</label>
          <select id="letterhead-watermark" name="watermark" value={values.watermark}
            onChange={event => field("watermark", event.target.value as LetterheadWatermark)}>
            {Object.entries(watermarks).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
        </div>
        <label className="flex items-center gap-2">
          <input type="checkbox" name="cover" checked={values.cover} onChange={event => field("cover", event.target.checked)} />
          Add a title page
        </label>
        {action && <div className="drafting-decision-actions">
          <Button type="submit" disabled={!style || !values.name.trim() || (editing && !changed)}>
            {pending ? "Saving…" : editing ? "Save new version" : "Create letterhead"}
          </Button>
          <Button type="button" variant="outline" disabled={!edits.previous.length} onClick={undo}>{undoLabel}</Button>
          <Button type="button" variant="outline" disabled={!changed} onClick={reset}>Reset</Button>
        </div>}
      </fieldset>
      {message && <p className="identity-error" role="alert">{message}</p>}
    </form>

    <section className="letterhead-sample" aria-labelledby="sample-title">
      <header><h2 id="sample-title">Live sample</h2><p>Fonts depend on availability on your device.</p></header>
      {style ? <iframe title="Sample contract layout" sandbox="" srcDoc={renderPrintDocument(sample, style)} />
        : <p role="status">Choose margins between 15 and 35 mm, and use a dark heading colour.</p>}
    </section>
  </div>
}
