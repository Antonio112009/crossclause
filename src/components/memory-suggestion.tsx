// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useState } from "react"
import { ArrowUpRight, BookmarkPlus, Check, CircleAlert, Copy, HelpCircle, RefreshCw } from "lucide-react"
import { useTranslations } from "next-intl"
import { Button } from "@/components/ui/button"
import type { MemoryData, MemoryFact, RunContractTest } from "@/lib/contract-tests"
import type { ExtractionResult } from "@/lib/memory-extraction"

type Suggestion = ExtractionResult["suggestions"][number]
type Props = {
  suggestion: Suggestion
  data: MemoryData
  clientId: string | null
  clientName?: string
  manage: RunContractTest
  disabled: boolean
  pending: (saving: boolean) => void
  invalidate: (reason: "stale" | "denied" | "unavailable") => void
  complete: (next?: MemoryData) => void
}

const normalise = (text: string) => text.normalize("NFC").toLowerCase().trim().replace(/\s+/gu, " ")

export function MemorySuggestion({ suggestion, data, clientId, clientName, manage, disabled, pending, invalidate, complete }: Props) {
  const t = useTranslations("smartMemory")
  const ct = useTranslations("contractTests")
  const { relation, matches, scope, targets, party } = suggestion
  const profile = party === "company" ? null : clientId
  const prior = matches.flatMap(match => data.facts.filter(entry =>
    entry.id === match.id && entry.version === match.version && entry.clientId === profile))
  const [editing, edit] = useState(false)
  const [replace, setReplace] = useState(relation === "conflict" && matches.length === 1 ? matches[0].id : "")
  const [text, setText] = useState(suggestion.text)
  const [kind, setKind] = useState(suggestion.kind)
  const [sources, setSources] = useState<Record<string, string>>({})
  const [general, setGeneral] = useState(false)
  const [decision, record] = useState<"saved" | "skipped">()
  const [error, fail] = useState<string>()
  const previous = prior.find(fact => fact.id === replace)
  const source = sources[replace] ?? previous?.source ?? ""
  const needsScope = scope !== "standing" || relation === "clarify"
  const duplicate = data.facts.some(entry => entry.clientId === profile && entry.kind === kind &&
    normalise(text) === normalise(entry.text))
  const stale = prior.length !== matches.length || (party === "client" && (!clientId || !clientName))
  const locked = disabled || stale || (!!replace && !previous) || !text.trim() || duplicate || (needsScope && !general)
  const Icon = { conflict: CircleAlert, duplicate: Copy, clarify: HelpCircle, new: BookmarkPlus }[relation]

  async function save() {
    if (locked) return
    pending(true)
    fail(undefined)
    try {
      const response = await manage({
        action: "remember", fact: { clientId: profile, kind, text: text.trim(), source: source.trim() },
        ...(previous ? { ref: { id: previous.id, version: previous.version } } :
          relation === "conflict" ? { conflicts: matches } : {}),
      })
      if (response.status === "memory") {
        record("saved")
        complete(response)
      } else if (response.status === "invalid" || response.status === "limit") fail(response.status)
      else invalidate(response.status === "denied" || response.status === "stale" ? response.status : "unavailable")
    } catch { invalidate("unavailable") }
    finally { pending(false) }
  }

  const label = party === "company" ? ct("company") : clientName
  if (decision === "skipped") return <p className="smem-meta" data-smart-skipped="">{t("skipped")} · {suggestion.text}</p>

  return <article className="smem-item" data-smart-suggestion={relation}>
    {decision ? <div role="status" data-smart-saved="">
      <strong className="smem-tag"><Check size={15} aria-hidden="true" />{ct("memory.saved")}</strong>
      <p className="smem-meta">{label} · {ct(kind)}</p>
      <p dir="auto">{text}</p>
      {replace && <p className="smem-meta">{t("kept")}</p>}
    </div> : <>
      <div className="smem-row">
        <strong className="smem-tag"><Icon size={15} aria-hidden="true" />{t(relation)}</strong>
        <span className="smem-meta">{label} · {ct(suggestion.kind)}</span>
      </div>
      <h4 dir="auto">{suggestion.text}</h4>
      {prior.map(fact => <div className="smem-before" key={fact.id}>
        <span>{t("prior", { version: fact.version })} · {ct(fact.kind)}</span>
        <p dir="auto">{fact.text}</p>
        {fact.source && <p className="smem-meta">{ct("sourceLabel")} · <bdi>{fact.source}</bdi></p>}
      </div>)}
      <p dir="auto">{suggestion.reason}</p>
      <details className="smem-original" open={editing || suggestion.text !== suggestion.quote}>
        <summary>{t("quote")} · {t(scope)}</summary>
        <blockquote dir="auto">{suggestion.quote}</blockquote>
      </details>
    </>}
    {targets.length > 0 && <section className="smem-links">
      <strong>{t("recheck")}</strong>
      {targets.map(item => <a key={item.href} data-smart-target={item.reason} href={item.href} target="_blank" rel="noopener noreferrer">
        <span><bdi>{item.title}</bdi><ArrowUpRight size={14} aria-hidden="true" /></span>
        <small><bdi>{item.project}</bdi> · {item.reason === "linked" ? t("linked", { test: item.test ?? "" }) :
          item.reason === "wording" ? t("wording", { term: item.term ?? "" }) : t("clientContext")}</small>
      </a>)}
    </section>}
    {!decision && (stale ? <p role="alert">{ct("memory.stale")}</p> : editing ?
      <form onSubmit={event => { event.preventDefault(); void save() }}>
        <fieldset className="smem-form" disabled={disabled}>
          {!!prior.length && <label>{t("action")}
            <select value={replace} data-smart-replace="" onChange={e => setReplace(e.target.value)}>
              <option value="">{t("separate")}</option>
              {prior.map(fact => <option value={fact.id} key={fact.id}>{t("replace")} · {fact.text}</option>)}
            </select>
          </label>}
          <label>{ct("memory.statement")}
            <textarea data-smart-text="" required rows={3} maxLength={400} dir="auto" value={text} onChange={e => setText(e.target.value)} />
          </label>
          <label>{ct("kind")}
            <select data-smart-kind="" value={kind} onChange={e => setKind(e.target.value as MemoryFact["kind"])}>
              {(["confirmed", "unknown", "hypothetical"] as const).map(k => <option key={k} value={k}>{ct(k)}</option>)}
            </select>
          </label>
          <label>{ct("sourceLabel")}
            <input data-smart-source="" placeholder={ct("sourceHint")} maxLength={200} value={source}
              onChange={e => setSources({ ...sources, [replace]: e.target.value })} />
          </label>
          {needsScope && <label className="smem-ack">
            <input type="checkbox" checked={general} required onChange={e => setGeneral(e.target.checked)} />
            {t("general")}
          </label>}
          {previous && <p className="smem-meta">{t("replacing", { version: previous.version })}</p>}
          {!previous && relation === "conflict" && <p className="smem-meta">{t("linkConflicts")}</p>}
          {duplicate && <p role="status">{t("identical")}</p>}
          {error && <p role="alert">{ct("memory." + error)}</p>}
          <div className="smem-row">
            <Button type="button" variant="ghost" onClick={() => edit(false)}>{ct("cancel")}</Button>
            <Button type="submit" data-smart-save="" disabled={locked}>
              {previous ? <RefreshCw data-icon="inline-start" aria-hidden="true" /> : <Check data-icon="inline-start" aria-hidden="true" />}
              {previous ? t("replace") : ct("memory.save")}
            </Button>
          </div>
        </fieldset>
      </form> : <div className="smem-row">
        <Button type="button" data-smart-skip="" variant="ghost" size="sm" disabled={disabled}
          onClick={() => { record("skipped"); complete() }}>{t("skip")}</Button>
        <Button type="button" data-smart-review="" variant="outline" size="sm" disabled={disabled}
          onClick={() => edit(true)}>{t("edit")}</Button>
      </div>)}
  </article>
}
