// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState, useId, useState } from "react"
import { useTranslations } from "next-intl"
import { LetterheadMarginWarnings } from "@/components/letterhead-margin-warnings"
import { Button } from "@/components/ui/button"
import type { RevisionLetterhead } from "@/lib/letterheads"

function optionKey(letterhead: RevisionLetterhead | null) {
  return letterhead ? letterhead.id + ":" + letterhead.version : "plain"
}

function LayoutPreview({ heading, layout, style, frameTitle, href }: {
  heading: string; layout: string; style?: RevisionLetterhead | null; frameTitle: string; href: string
}) {
  const title = useId()
  return <section className="letterhead-sample" aria-labelledby={title}>
    <header><h3 id={title}>{heading}</h3><p>{layout}</p></header>
    {style && <LetterheadMarginWarnings style={style} />}
    <iframe title={frameTitle} sandbox="allow-same-origin" src={href} />
  </section>
}

export function LetterheadForm({ selected, letterheads, action, previewHref, revision }: {
  selected: RevisionLetterhead | null; letterheads: RevisionLetterhead[]
  previewHref: string; revision: number
  action: (_previous: string | null, form: FormData) => Promise<string | null>
}) {
  const t = useTranslations("contractLetterhead")
  const [message, submit, pending] = useActionState(action, null)
  const original = optionKey(selected)
  const [choice, setChoice] = useState(original)
  const [previewOpen, setPreviewOpen] = useState(false)
  const choices = selected && !letterheads.some(item => optionKey(item) === original)
    ? [selected, ...letterheads] : letterheads
  const proposed = choices.find(item => optionKey(item) === choice)
  const comparing = choice !== original
  const savedQuery = new URLSearchParams({ revision: String(revision) })
  const proposedQuery = new URLSearchParams({ revision: String(revision), layout: choice })
  const describe = (layout?: RevisionLetterhead | null) =>
    layout ? t("version", { name: layout.name, version: layout.version }) : t("plainLayout")

  return <div className="contract-layout-settings">
    <form className="identity-form" action={submit}>
      <div className="identity-input">
        <label htmlFor="client-letterhead">{t("field")}</label>
        <select id="client-letterhead" name="letterhead" value={choice}
          onChange={event => setChoice(event.target.value)} disabled={pending}>
          <option value="plain">{t("plain")}</option>
          {choices.map(item => <option key={optionKey(item)} value={optionKey(item)}>
            {describe(item)}
          </option>)}
        </select>
      </div>
      <div className="drafting-decision-actions">
        <Button type="button" variant="outline" aria-expanded={previewOpen} aria-controls="contract-letterhead-preview"
          onClick={() => setPreviewOpen(open => !open)}>{t(previewOpen ? "close" : "open")}</Button>
        <Button type="submit" disabled={pending || !comparing}>{t(pending ? "saving" : "apply")}</Button>
      </div>
      {message && <p className="identity-error" role="alert">{message}</p>}
    </form>
    <div id="contract-letterhead-preview" hidden={!previewOpen}>
      {previewOpen && <>
        <p>{t("revision", { revision })}</p>
        <div className="contract-layout-previews">
          <LayoutPreview heading={t("saved")} layout={describe(selected)} style={selected} frameTitle={t("savedFrame")}
            href={previewHref + "?" + savedQuery} />
          {comparing && <LayoutPreview heading={t("proposed")} layout={describe(proposed)} style={proposed} frameTitle={t("proposedFrame")}
            href={previewHref + "?" + proposedQuery} />}
        </div>
      </>}
    </div>
  </div>
}
