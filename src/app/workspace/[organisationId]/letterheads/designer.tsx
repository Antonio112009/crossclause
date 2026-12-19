// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState, useRef, useState } from "react"
import { useTranslations } from "next-intl"
import { LetterheadMarginWarnings } from "@/components/letterhead-margin-warnings"
import { Button } from "@/components/ui/button"
import type { ClientDraft } from "@/lib/contract"
import {
  letterheadBodySize, letterheadFootnoteSizes, letterheadHeadingLimit, letterheadListIndent, letterheadLogoAlignments,
  letterheadMarginLineLimit, letterheadNameLimit, letterheadPaper, letterheadTypefaces, letterheadWatermarks, parseLetterhead,
  parseLetterheadBodySize, type LetterheadDetails, type LetterheadLogoAlignment, type LetterheadWatermark,
} from "@/lib/letterheads"
import { inspectStaticLetterheadPng, letterheadLogoBytes } from "@/lib/letterhead-logo"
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
    ] }, { kind: "bulletList", items: [[{
      kind: "paragraph", content: [{ kind: "text", text: "Include the agreed delivery dates.", marks: [] }],
    }]] }],
  }],
}

type SaveLetterhead = (_previous: string | null, form: FormData) => Promise<string | null>
type LogoUpload = { file: File; source: string }
type LetterheadForm = Omit<LetterheadDetails, "margin" | "cover" | "contents" | "footer" | "runningHeader" | "watermark" | "bodyFontSize" | "logoAlignment" | "listIndent" | "footnoteFontSize"> & {
  margin: string; bodyFontSize: string; cover: boolean; contents: boolean; footer: string; runningHeader: string; watermark: LetterheadWatermark;
  logoAlignment: LetterheadLogoAlignment; logo?: LogoUpload | null; listIndent: string; footnoteFontSize: string
}
type LetterheadEdits = { values: LetterheadForm; previous: LetterheadForm[]; field?: keyof LetterheadForm }

export function LetterheadDesigner({ initial, action, editing, initialLogo }: {
  initial: LetterheadDetails; action?: SaveLetterhead; editing: boolean; initialLogo?: string
}) {
  const t = useTranslations("letterheadDesigner")
  const saved: LetterheadForm = { ...initial, margin: String(initial.margin),
    bodyFontSize: String(initial.bodyFontSize ?? letterheadBodySize.default), cover: Boolean(initial.cover),
    contents: Boolean(initial.contents), footer: initial.footer ?? "", runningHeader: initial.runningHeader ?? "",
    watermark: initial.watermark ?? "none", logoAlignment: initial.logoAlignment ?? "automatic", logo: undefined,
    listIndent: String(initial.listIndent ?? letterheadListIndent.default), footnoteFontSize: String(initial.footnoteFontSize ?? "") }
  const [edits, setEdits] = useState<LetterheadEdits>({ values: saved, previous: [] })
  const [message, submit, pending] = useActionState(action ?? (async () => null), null)
  const [logoError, setLogoError] = useState(false)
  const [logoLoading, setLogoLoading] = useState(false)
  const logoAttempt = useRef(0)
  const { values } = edits
  const style = parseLetterhead({ ...values, name: "Sample" })
  const logo = values.logo === undefined ? initialLogo : values.logo?.source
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

  function cancelLogoRead() {
    logoAttempt.current++
    setLogoError(false)
    setLogoLoading(false)
  }

  function readLogo(file: File) {
    cancelLogoRead()
    if (file.size > letterheadLogoBytes || (file.type && file.type !== "image/png")) {
      setLogoError(true)
      return
    }
    const attempt = logoAttempt.current
    setLogoLoading(true)
    const reader = new FileReader()
    reader.onloadend = async () => {
      if (attempt !== logoAttempt.current) return
      const encoded = typeof reader.result === "string" ? reader.result.split(",", 2)[1] : undefined
      const format = encoded && inspectStaticLetterheadPng(Uint8Array.from(atob(encoded), character => character.charCodeAt(0)))
      if (!format) {
        setLogoLoading(false)
        setLogoError(true)
        return
      }
      const image = new Image()
      const source = "data:image/png;base64," + encoded
      image.src = source
      const decoded = await image.decode().then(() => true, () => false)
      if (attempt !== logoAttempt.current) return
      setLogoLoading(false)
      if (decoded && image.naturalWidth === format.width && image.naturalHeight === format.height) {
        field("logo", { file, source })
      } else setLogoError(true)
    }
    reader.readAsDataURL(file)
  }

  function submitLetterhead(form: FormData) {
    if (values.logo) form.set("logo", values.logo.file)
    if (values.logo === null) form.set("removeLogo", "on")
    submit(form)
  }

  function undo() {
    cancelLogoRead()
    setEdits(current => {
      const previous = current.previous.at(-1)
      return previous ? { values: previous, previous: current.previous.slice(0, -1) } : current
    })
  }

  function reset() {
    cancelLogoRead()
    setEdits({ values: saved, previous: [] })
  }

  return <div className="letterhead-designer">
    <form className="identity-card identity-form letterhead-controls" action={submitLetterhead}
      onBlur={() => setEdits(current => current.field ? { ...current, field: undefined } : current)}>
      <fieldset disabled={!action || pending}>
        <legend>{t("pageSettings")}</legend>
        <div className="identity-input">
          <label htmlFor="letterhead-name">{t("name")}</label>
          <input id="letterhead-name" name="name" required maxLength={letterheadNameLimit}
            value={values.name} onChange={event => field("name", event.target.value)} />
        </div>
        <div className="identity-input">
          <label htmlFor="letterhead-paper">{t("paperSize")}</label>
          <select id="letterhead-paper" name="paper" value={values.paper}
            onChange={event => field("paper", event.target.value as LetterheadDetails["paper"])}>
            {Object.entries(letterheadPaper).map(([id, option]) => <option key={id} value={id}>{option.label}</option>)}
          </select>
        </div>
        <div className="identity-input">
          <label htmlFor="letterhead-margin">{t("margins")}</label>
          <input id="letterhead-margin" name="margin" type="number" required min={15} max={35} step={1} value={values.margin}
            onChange={event => field("margin", event.target.value)} />
        </div>
        <div className="identity-input">
          <label htmlFor="letterhead-typeface">{t("typeface")}</label>
          <select id="letterhead-typeface" name="typeface" value={values.typeface}
            onChange={event => field("typeface", event.target.value as LetterheadDetails["typeface"])}>
            {Object.keys(letterheadTypefaces).map(id => <option key={id} value={id}>{t(`typefaces.${id}`)}</option>)}
          </select>
        </div>
        <div className="identity-input">
          <label htmlFor="letterhead-body-font-size">{t("bodyFontSize")}</label>
          <input id="letterhead-body-font-size" name="bodyFontSize" type="number" required value={values.bodyFontSize}
            min={letterheadBodySize.min} max={letterheadBodySize.max} step={letterheadBodySize.step}
            onChange={event => field("bodyFontSize", event.target.value)} />
        </div>
        <div className="identity-input">
          <label htmlFor="letterhead-list-indent">{t("listIndent")}</label>
          <select id="letterhead-list-indent" name="listIndent" value={values.listIndent}
            onChange={event => field("listIndent", event.target.value)}>
            {letterheadListIndent.choices.map(size => <option key={size} value={size}>{t("points", { size })}</option>)}
          </select>
        </div>
        <div className="identity-input">
          <label htmlFor="letterhead-footnote-font-size">{t("footnoteFontSize")}</label>
          <select id="letterhead-footnote-font-size" name="footnoteFontSize" value={values.footnoteFontSize}
            onChange={event => field("footnoteFontSize", event.target.value)}>
            <option value="">{t("footnoteFormatDefault")}</option>
            {letterheadFootnoteSizes.map(size => <option key={size} value={size}>{t("points", { size })}</option>)}
          </select>
        </div>
        <div className="identity-input">
          <label htmlFor="letterhead-colour">{t("headingColour")}</label>
          <input id="letterhead-colour" name="colour" type="color" value={values.colour}
            onChange={event => field("colour", event.target.value)} />
        </div>
        <div className="identity-input">
          <label htmlFor="letterhead-heading">{t("firstHeading")}</label>
          <input id="letterhead-heading" name="heading" maxLength={letterheadHeadingLimit}
            value={values.heading} onChange={event => field("heading", event.target.value)} />
        </div>
        <div className="identity-input">
          <label htmlFor="letterhead-running-header">{t("runningHeader")}</label>
          <input id="letterhead-running-header" name="runningHeader" maxLength={letterheadMarginLineLimit}
            value={values.runningHeader} onChange={event => field("runningHeader", event.target.value)} />
        </div>
        <div className="identity-input">
          <label htmlFor="letterhead-footer">{t("footer")}</label>
          <input id="letterhead-footer" name="footer" maxLength={letterheadMarginLineLimit}
            value={values.footer} onChange={event => field("footer", event.target.value)} />
        </div>
        <div className="identity-input">
          <label htmlFor="letterhead-watermark">{t("watermark")}</label>
          <select id="letterhead-watermark" name="watermark" value={values.watermark}
            onChange={event => field("watermark", event.target.value as LetterheadWatermark)}>
            {Object.keys(letterheadWatermarks).map(id => <option key={id} value={id}>{t(`watermarks.${id}`)}</option>)}
          </select>
        </div>
        <div className="identity-input">
          <label htmlFor="letterhead-logo">{t("logo")}</label>
          <input id="letterhead-logo" type="file" accept="image/png,.png" aria-describedby="letterhead-logo-help"
            onChange={event => {
              const file = event.currentTarget.files?.[0]
              event.currentTarget.value = ""
              if (file) readLogo(file)
            }} />
          <span id="letterhead-logo-help">{t("logoHelp")}</span>
          {values.logo && <span>{values.logo.file.name}</span>}
          {logoError && <p className="identity-error" role="alert">{t("invalidLogo")}</p>}
          {logo && <Button type="button" variant="outline" onClick={() => {
            cancelLogoRead()
            field("logo", initialLogo ? null : undefined)
          }}>{t("removeLogo")}</Button>}
        </div>
        <div className="identity-input">
          <label htmlFor="letterhead-logo-alignment">{t("logoAlignment")}</label>
          <select id="letterhead-logo-alignment" name="logoAlignment" value={values.logoAlignment}
            onChange={event => field("logoAlignment", event.target.value as LetterheadLogoAlignment)}>
            {letterheadLogoAlignments.map(id => <option key={id} value={id}>{t(`logoAlignments.${id}`)}</option>)}
          </select>
        </div>
        <label className="flex items-center gap-2">
          <input type="checkbox" name="cover" checked={values.cover} onChange={event => field("cover", event.target.checked)} />
          {t("cover")}
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" name="contents" checked={values.contents}
            onChange={event => field("contents", event.target.checked)} />
          {t("contents")}
        </label>
        {action && <div className="drafting-decision-actions">
          <Button type="submit" disabled={logoLoading || !style || !values.name.trim() || (editing && !changed)}>
            {t(pending ? "saving" : editing ? "saveVersion" : "create")}
          </Button>
          <Button type="button" variant="outline" disabled={!edits.previous.length} onClick={undo}>{t("undo")}</Button>
          <Button type="button" variant="outline" disabled={!changed} onClick={reset}>{t("reset")}</Button>
        </div>}
      </fieldset>
      {message && <p className="identity-error" role="alert">{message}</p>}
    </form>

    <section className="letterhead-sample" aria-labelledby="sample-title">
      <header><h2 id="sample-title">{t("liveSample")}</h2><p>{t("fontAvailability")}</p></header>
      {style && <LetterheadMarginWarnings style={style} />}
      {style?.runningHeader && <dl className="border rounded-md bg-white px-4 py-2">
        <dt className="text-sm text-muted-foreground">{t("runningHeader")}</dt>
        <dd style={{ color: style.colour, fontFamily: letterheadTypefaces[style.typeface].css }} data-running-header-sample>
          {style.runningHeader}
        </dd>
      </dl>}
      {style ? <iframe title={t("sampleTitle")} sandbox="" srcDoc={renderPrintDocument(sample, style, logo)} />
        : <p role="status">{t(parseLetterheadBodySize(values.bodyFontSize) === null ? "invalidBodySize" : "invalidStyle")}</p>}
    </section>
  </div>
}
