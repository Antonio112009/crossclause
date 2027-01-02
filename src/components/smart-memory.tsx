// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useEffect, useEffectEvent, useRef, useState } from "react"
import { ArrowLeft, ArrowRight, Brain, Check, LayoutDashboard, LockKeyhole, RotateCcw, Sparkles } from "lucide-react"
import { useLocale, useTranslations } from "next-intl"
import { Button } from "@/components/ui/button"
import { MemorySuggestion } from "./memory-suggestion"
import { depthFor, modelFor, reasoningDepths, type ModelChatOptions, type ReasoningDepth } from "@/lib/model-chat"
import { memoryClientLabel, type MemoryData, type RunContractTest } from "@/lib/contract-tests"
import type { ExtractMemory, ExtractionPreview, ExtractionRequest, ExtractionResponse, ExtractionResult } from "@/lib/memory-extraction"
import "./smart-memory.css"

type Props = {
  options: ModelChatOptions
  revision: number
  saved: boolean
  initial: string
  manage: RunContractTest
  extract: ExtractMemory
  hidden: boolean
  changed: () => void
  close: () => void
}

type Failure = Exclude<ExtractionResponse, ExtractionResult | ExtractionPreview>
type Preview = { receipt: ExtractionPreview; request: ExtractionRequest }

export function SmartMemory({ options, revision, saved, initial, manage, extract, hidden, changed, close }: Props) {
  const t = useTranslations("smartMemory")
  const ct = useTranslations("contractTests")
  const generator = useTranslations("companyExperience.generator")
  const locale = useLocale() === "ru" ? "ru" : "en-GB"
  const [message, setMessage] = useState(initial)
  const [client, setClient] = useState("")
  const [data, setData] = useState<MemoryData>()
  const [selected, select] = useState<string[]>([])
  const [attempt, reload] = useState(0)
  const preset = modelFor("review", options.routes)
  const models = options.models.filter(item => item.id === preset || options.routes?.choices?.includes(item.id))
  const [route, setRoute] = useState(models.find(item => item.id === preset)?.id ?? models[0]?.id)
  const [depth, setDepth] = useState<ReasoningDepth>(() => depthFor("review", options.routes))
  const choice = models.find(item => item.id === route)
  const [busy, setBusy] = useState<"previewing" | "sending" | "saving">()
  const [preview, setPreview] = useState<Preview>()
  const [result, setResult] = useState<ExtractionResult>()
  const [failure, fail] = useState<Failure>()
  const [decided, decide] = useState<number[]>([])
  const body = useRef<HTMLDivElement>(null)
  const editor = useRef<HTMLTextAreaElement>(null)
  const [rechecking, recheck] = useState(false)
  const selectedClient = data?.clients.find(item => item.id === client)
  const clientLabel = selectedClient && data ? memoryClientLabel(selectedClient, data.clients) : undefined
  const facts = data?.facts.filter(fact => !fact.clientId || fact.clientId === client) ?? []
  const stale = preview && preview.request.revision !== revision

  function invalidate(status: "denied" | "stale" | "unavailable" | "withheld") {
    setData(undefined)
    setPreview(undefined)
    setResult(undefined)
    select([])
    setClient("")
    fail({ status })
  }

  // Keep unsaved edits in place while hiding the private report until the
  // original editor, selected statements and every destination are authorised.
  const validate = useEffectEvent(async () => {
    if (!data) return
    const targets = result?.suggestions.flatMap(item => item.targets.map(({ projectId, contractId }) =>
      ({ projectId, contractId, clientId: item.party === "client" ? client : null }))) ?? []
    const latest = await manage({ action: "memory", targets }).catch(() => null)
    if (latest?.status !== "memory") return invalidate(latest ? "denied" : "unavailable")
    if ((client && !latest.clients.some(entry => entry.id === client && entry.name === selectedClient?.name)) ||
        selected.some(id => !latest.facts.some(item => item.id === id &&
          item.version === data.facts.find(previous => previous.id === id)?.version))) return invalidate("stale")
    setData(latest)
  })

  useEffect(() => {
    const returning = () => recheck(true)
    if (hidden) returning()
    window.addEventListener("focus", returning)
    return () => window.removeEventListener("focus", returning)
  }, [hidden])

  useEffect(() => {
    if (!rechecking || hidden || busy) return
    let active = true
    void validate().finally(() => { if (active) recheck(false) })
    return () => { active = false }
  }, [rechecking, hidden, busy])

  useEffect(() => {
    let active = true
    void manage({ action: "memory" }).then(response => {
      if (!active) return
      if (response.status === "memory") {
        setData(response)
        setClient(value => response.clients.some(item => item.id === value) ? value : "")
        editor.current?.focus()
      } else fail({ status: "denied" })
    }).catch(() => { if (active) fail({ status: "unavailable" }) })
    return () => { active = false }
  }, [manage, attempt])

  useEffect(() => {
    if (!preview && !result && !failure) return
    body.current?.scrollTo(0, 0)
    body.current?.focus({ preventScroll: true })
  }, [preview, result, failure])

  function startOver() {
    setData(undefined)
    select([])
    fail(undefined)
    setPreview(undefined)
    setResult(undefined)
    decide([])
    reload(n => n + 1)
  }

  async function submit() {
    if (!saved || busy || !choice || !data || stale) return
    const request: ExtractionRequest = preview ? { ...preview.request, approval: preview.receipt.approval } : {
      route, depth: choice.reasoning ? depth : "auto", revision, locale, message: message.trim(), clientId: client || null,
      compare: facts.filter(fact => selected.includes(fact.id)).map(({ id, version }) => ({ id, version })),
    }
    setBusy(preview ? "sending" : "previewing")
    fail(undefined)
    try {
      const response = await extract(request)
      setPreview(undefined)
      if (response.status === "preview") setPreview({ request, receipt: response })
      else if (response.status === "extracted") setResult(response)
      else {
        if (response.status === "denied" || response.status === "stale" || response.status === "withheld") invalidate(response.status)
        else fail(response)
      }
    } catch {
      setPreview(undefined)
      fail({ status: preview ? "uncertain" : "unavailable" })
    } finally { setBusy(undefined) }
  }

  const receipt = preview?.receipt
  const privateContext = clientLabel ? ct("company") + " · " + clientLabel : ct("company")
  const anyPending = !!result && decided.length < result.suggestions.length
  function leave() {
    if (busy === "saving") return
    if ((busy === "sending" || anyPending || message !== initial && !result) &&
        !window.confirm(t(busy === "sending" ? "leaveSending" : "leave"))) return
    close()
  }

  return <section className="smem" data-smart-memory="" aria-label={t("title")} onKeyDown={event => {
    if (event.key === "Escape" && !(event.target instanceof HTMLSelectElement)) {
      event.preventDefault()
      event.stopPropagation()
      leave()
    }
  }}>
    <header>
      <Button type="button" variant="ghost" size="icon-sm" aria-label={t("back")} title={t("back")}
        data-smart-back="" disabled={busy === "saving"} onClick={leave}><ArrowLeft aria-hidden="true" /></Button>
      <h3>{t("title")}</h3>
      <LockKeyhole size={15} aria-label={t("private")} />
      <a href={`/workspace/${options.organisationId}/memory`} target="_blank" rel="noopener noreferrer"
        aria-label={t("dashboard")} title={t("dashboard")} className="p-1 text-primary">
        <LayoutDashboard size={17} aria-hidden="true" />
      </a>
    </header>
    <div className="smem-body" ref={body} tabIndex={-1} inert={rechecking} style={rechecking ? { visibility: "hidden" } : undefined}>
      {!saved && <p role="alert">{t("unsaved")}</p>}
      {failure && <div role="alert" data-smart-error={failure.status}>
        {["budget", "retention", "duplicate", "uncertain"].includes(failure.status)
          ? ct("error." + failure.status) : t("error." + failure.status)}
        {failure.status === "invalidReview" && <p>{t("usage", { model: failure.model, cost: (failure.pence / 100).toFixed(2) })}</p>}
      </div>}
      {!data ? failure ? <Button type="button" variant="outline" onClick={startOver}>{ct("memory.reload")}</Button> :
        <p role="status">{ct("memory.loading")}</p> :
        result ? <>
          <div className="smem-heading">
            <strong>{t("found", { count: result.suggestions.length })}</strong>
            <span>{t("usage", { model: result.model, cost: (result.pence / 100).toFixed(2) })}</span>
          </div>
          {!decided.length && <p className="smem-meta">{result.suggestions.length ? t("reviewHint") : t("empty")}</p>}
          <details className="smem-original"><summary>{t("original")}</summary><p dir="auto">{message}</p></details>
          {result.suggestions.map((suggestion, index) =>
            <MemorySuggestion key={index} suggestion={suggestion} clientId={client || null} clientName={clientLabel}
              data={data} manage={manage} disabled={!!busy || !saved} pending={value => setBusy(value ? "saving" : undefined)}
              invalidate={invalidate}
              complete={next => {
                decide(values => [...values, index])
                if (next) { setData(next); changed() }
              }} />)}
          <Button type="button" variant="outline" disabled={!!busy}
            onClick={() => { if (!anyPending || window.confirm(t("leave"))) startOver() }}>
            <RotateCcw data-icon="inline-start" aria-hidden="true" />{t("again")}
          </Button>
        </> : receipt ? <>
          <div className="smem-heading">
            <strong>{t("check")}</strong>
            <span>{privateContext}</span>
          </div>
          <blockquote dir="auto">{message}</blockquote>
          <p>{t("compared", { count: selected.length })}</p>
          <div className="smem-receipt" data-smart-preview="">
            <strong>{receipt.provider} · {receipt.model} · {generator("levels." + receipt.depth)}</strong>
            <p>{receipt.origin}</p>
            <p>{generator("terms", { days: receipt.retentionDays, bytes: receipt.bytes, cost: (receipt.maxPence / 100).toFixed(2) })}</p>
            <details><summary>{generator("outbound")}</summary>
              <pre tabIndex={0}>{receipt.instructions}</pre>
              <pre tabIndex={0}>{receipt.input}</pre>
            </details>
          </div>
          <p className="smem-meta">{t("privacy")}</p>
          {stale && <p role="alert">{t("error.stale")}</p>}
        </> : <fieldset className="smem-form" disabled={!!busy}>
          <label>{t("account")}
            <textarea data-smart-message="" ref={editor} maxLength={6000} value={message} rows={5} dir="auto"
              placeholder={t("example")} onChange={e => setMessage(e.target.value)} />
          </label>
          <label>{t("parties")}
            <select value={client} data-smart-profile="" onChange={event => {
              setClient(event.target.value)
              select(selected.filter(id => facts.some(fact => fact.id === id && !fact.clientId)))
            }}>
              <option value="">{t("ourOnly")}</option>
              {data.clients.map(item => <option value={item.id} key={item.id}>
                {ct("company")} + {memoryClientLabel(item, data.clients)}
              </option>)}
            </select>
          </label>
          {!data.clients.length && <p className="smem-meta">{ct("memory.noClients")}</p>}
          {!!facts.length && <div className="smem-compare">
            <div className="smem-row">
              <strong>{t("compare")}</strong>
              <Button type="button" variant="link" size="xs" onClick={() => select(selected.length === facts.length ? [] : facts.map(fact => fact.id))}>
                {selected.length === facts.length ? t("none") : t("all")}
              </Button>
            </div>
            <p className="smem-meta">{t("compareHint")}</p>
            <div className="smem-facts">
              {facts.map(fact => <label key={fact.id}>
                <input type="checkbox" data-smart-compare="" checked={selected.includes(fact.id)}
                  onChange={e => select(e.target.checked ? [...selected, fact.id] : selected.filter(id => id !== fact.id))} />
                <span><span className="smem-meta">{fact.clientId ? clientLabel : ct("company")} · {ct(fact.kind)}</span>
                  <bdi>{fact.text}</bdi></span>
              </label>)}
            </div>
          </div>}
          <div className="smem-model">
            <label>{generator("model")}
              <select value={route} onChange={e => setRoute(e.target.value)}>
                {models.map(model => <option value={model.id} key={model.id}>{model.provider} · {model.model}</option>)}
              </select>
            </label>
            {choice?.reasoning && <label>{generator("depth")}
              <select value={depth} onChange={e => setDepth(e.target.value as ReasoningDepth)}>
                {reasoningDepths.map(level => <option key={level} value={level}>{generator("levels." + level)}</option>)}
              </select>
            </label>}
          </div>
          <p className="smem-meta">{t("privacy")}</p>
        </fieldset>}
    </div>
    {data && <footer>
      {rechecking ? <p role="status">{ct("memory.loading")}</p> : busy ? <p role="status">{t(busy)}</p> : result ? <>
        <span>{t("processed", { done: decided.length, count: result.suggestions.length })}</span>
        <Button type="button" onClick={leave}><Check data-icon="inline-start" aria-hidden="true" />{t("back")}</Button>
      </> : receipt ? <>
        <Button type="button" variant="outline" onClick={() => { setPreview(undefined); editor.current?.focus() }}>{t("revise")}</Button>
        <Button type="button" data-smart-send="" onClick={() => void submit()} disabled={!saved || !!stale}>
          <Sparkles data-icon="inline-start" aria-hidden="true" />{t("send")}
        </Button>
      </> : <>
        <span><Brain size={15} aria-hidden="true" />{t("selected", { count: selected.length })}</span>
        <Button type="button" data-smart-inspect="" disabled={!saved || !choice || !message.trim()} onClick={() => void submit()}>
          {generator("preview")}<ArrowRight data-icon="inline-end" aria-hidden="true" />
        </Button>
      </>}
    </footer>}
  </section>
}
