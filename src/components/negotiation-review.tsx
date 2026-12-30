// SPDX-License-Identifier: AGPL-3.0-only
import { useRef, useState } from "react"
import { createTranslator, useLocale, useTranslations } from "next-intl"
import { ArrowRight, Check, CheckCheck, Copy, Mail, Sparkles } from "lucide-react"
import { Button } from "./ui/button"
import { NegotiationChange, type ReplyPoint } from "./negotiation-change"
import type { LedgerControl } from "./negotiation-history"
import { RecordRound, roundPoint } from "./negotiation-round"
import { Flags, Strategy } from "./negotiation-strategy"
import { localWarnings } from "@/lib/negotiation-warnings"
import type { NegotiationLedger, StrategyResult, WarningInput } from "@/lib/negotiation-history"
import { depthFor, modelFor, reasoningDepths, type ReasoningDepth } from "@/lib/model-chat"
import { negotiationBatchLimit, type NegotiationBase, type NegotiationProps, type NegotiationRequest,
  type NegotiationResult, type ReturnChange } from "@/lib/negotiation"

type ReviewProps = NegotiationProps & { base: NegotiationBase; changes: ReturnChange[]; source: string; access: LedgerControl }

function Draft({ content, stale, close, context }: {
  content: string; stale: boolean; close: (text: string) => void; context: Omit<WarningInput, "reply">
}) {
  const t = useTranslations("negotiation")
  const [text, setText] = useState(content)
  const [copy, setCopy] = useState<"copied" | "failed">()
  const flags = localWarnings({ ...context, reply: text }).filter(flag => flag.source === "reply" || flag.kind === "custom")
  return <section className="neg-sheet neg-stack neg-letter">
    <h2><Mail aria-hidden="true" />{t("draft")}</h2>
    {stale ? <p className="neg-warning" data-neg-stale="" role="alert">{t("outdated")}</p>
      : <p className="neg-small">{t("checkReply")}</p>}
    <label className="neg-field">{t("outgoing")}
      <textarea data-neg-draft="" autoFocus spellCheck={false} rows={14} dir="auto" value={text}
        onChange={event => { setText(event.target.value); setCopy(undefined) }} />
    </label>
    <p className="neg-small">{t("strategy.local")}</p>
    <Flags flags={flags} rules={context.ledger.rules} />
    <div className="neg-actions">
      <Button type="button" variant="outline" data-neg-edit="" onClick={() => close(text)}>{t("edit")}</Button>
      {copy && <p role="status">{t(copy)}</p>}
      <Button type="button" data-neg-copy="" disabled={stale || !text.trim()} onClick={async () => {
        try { await navigator.clipboard.writeText(text); setCopy("copied") }
        catch { setCopy("failed") }
      }}><Copy data-icon="inline-start" aria-hidden="true" />{t("copy")}</Button>
    </div>
  </section>
}

export function NegotiationReview({ base, href, changes, models, review, propose, source, letters, access }: ReviewProps) {
  const t = useTranslations("negotiation")
  const generator = useTranslations("companyExperience.generator")
  const semantic = useTranslations("semanticReview")
  const library = useTranslations("scenarioLibrary")
  const locale = useLocale() === "ru" ? "ru" : "en-GB"
  const preset = modelFor("review", models?.routes)
  const choices = models?.models.filter(model => model.id === preset || models.routes?.choices?.includes(model.id))
  const [role, setRole] = useState<NegotiationRequest["role"]>("supplier")
  const [route, setRoute] = useState(preset)
  const [depth, setDepth] = useState<ReasoningDepth>(() => depthFor("review", models?.routes))
  const [replyLocale, setReplyLocale] = useState<NegotiationRequest["replyLocale"]>("en-GB")
  const [points, setPoints] = useState<ReplyPoint[]>(() => changes.map(() => ({ position: "" })))
  // Unmatched passages can contain a cover page or contact details. They are
  // still selectable but must be included deliberately.
  const [selected, setSelected] = useState(() =>
    changes.flatMap((item, i) => item.clause === null ? [] : [i]).slice(0, negotiationBatchLimit))
  const [response, setResponse] = useState<NegotiationResult>()
  const [pending, setPending] = useState<"preparing" | "sending">()
  const [draft, setDraft] = useState<{ original: string; text: string; open: boolean }>()
  const { ledger, busy, setBusy } = access
  const [strategyItems, setStrategyItems] = useState<number[]>([])
  const [strategyLetter, setStrategyLetter] = useState<string>()
  const [advice, setAdvice] = useState<{ ledger: NegotiationLedger; result: StrategyResult }>()
  const strategy = advice?.ledger === ledger ? advice.result : undefined
  const canAssess = !!models?.fields.includes("negotiation")
  const lock = useRef(false)
  const choice = choices?.find(model => model.id === route)
  const count = points.filter(item => item.position).length
  const hasReview = points.some(item => item.finding)
  const unfinished = (point: ReplyPoint, i: number) => !!point.position && (
    !changes[i].clause && !point.subject?.trim() ||
    (point.position === "decline" || point.position === "counter") && !point.reason?.trim() ||
    point.position === "counter" && !point.counter?.trim() ||
    point.position === "clarify" && !point.question?.trim())
  const incomplete = points.some(unfinished)
  const missing = (index: number) => unfinished(points[index], index) ||
    points[index].agreed !== undefined && !points[index].agreed?.trim()
  const clauses = new Map(base.clauses.map(item => [item.clause, item]))
  const record = points.map((point, i) => roundPoint(changes[i], point))
  const context = { ledger, base, role, points: record }
  const flags = localWarnings({ ...context, reply: "" })
  const hasContext = !!ledger.rules.length || strategyItems.some(index => {
    const clause = clauses.get(changes[index].clause ?? "")
    return clause && ledger.terms.some(term => term.clauseId === clause.id)
  })

  async function request(approval?: string) {
    if (lock.current || !choice || !selected.length || selected.length > negotiationBatchLimit) return
    lock.current = true
    setBusy(true)
    setResponse(undefined)
    setPending(approval ? "sending" : "preparing")
    try {
      const result = await review({ revision: base.revision, sent: base.sent, role, route, depth: choice.reasoning ? depth : "auto",
        locale, replyLocale, changes: selected.map(index => changes[index]) }, approval)
      setResponse(result)
      if (result.status === "reviewed") {
        setAdvice(undefined)
        setPoints(previous => previous.map((item, index) => {
          const finding = result.findings[selected.indexOf(index)]
          if (!finding) return item
          return { finding, model: result.model, reason: finding.replyReason, question: finding.question, counter: finding.counter, ...item }
        }))
        setSelected([])
        const first = Math.min(...selected)
        requestAnimationFrame(() => document.getElementById("neg-analysis-" + first)?.focus())
      }
    } catch {
      setResponse({ status: approval ? "uncertain" : "unavailable" })
    } finally {
      setPending(undefined)
      setBusy(false)
      lock.current = false
    }
  }

  function composeReply() {
    // Use only the outward fields. Never interpolate internal assessments or the round label.
    const letter = createTranslator({ locale: replyLocale, messages: letters[replyLocale] })
    const parts = points.flatMap(({ position, subject, reason, counter, question }, index) => {
      if (!position) return []
      const change = changes[index]
      const heading = change.clause ? clauses.get(change.clause)?.heading : undefined
      const reference = change.clause ? letter(change.kind, { clause: change.clause }) : subject?.trim()
      const title = [reference, heading].filter(Boolean).join(" · ")
      const message = position === "clarify" ? question : position === "counter" ? [reason, letter("counter")].join(" ")
        : [letter(position), position === "decline" && reason].filter(Boolean).join(" ")
      return [[title, message, position === "counter" && counter].filter(Boolean).join("\n")]
    })
    return [letter("opening"), ...parts, letter("closing")].join("\n\n")
  }

  function previewReply() {
    const original = composeReply()
    if (draft && original !== draft.original && draft.text !== draft.original && !window.confirm(t("replaceDraft"))) return
    if (original !== draft?.original) { setStrategyLetter(undefined); setAdvice(undefined) }
    setDraft({ original, text: original === draft?.original ? draft.text : original, open: true })
  }

  function followUp() {
    setPoints(previous => previous.map(point => ({ ...point, agreed: undefined, concession: "none" })))
    setAdvice(undefined)
    setStrategyLetter(undefined)
  }
  const roleSelector = <label className="neg-field">{t("role")}
    <select data-neg-role="" value={role} disabled={hasReview} onChange={event => {
      setRole(event.target.value as NegotiationRequest["role"]); setResponse(undefined); setAdvice(undefined)
    }}>
      <option value="supplier">{library("supplier")}</option>
      <option value="client">{library("client")}</option>
    </select>
  </label>
  if (!changes.length) return <div className="neg-intake">
    <fieldset className="neg-sheet neg-stack" disabled={busy}>
      <h2><Check aria-hidden="true" />{t("same")}</h2><p>{t("check")}</p>
      {roleSelector}
    </fieldset>
    <RecordRound access={access} base={base} role={role} source={source} points={[]} reply="" incomplete={false} followUp={followUp} />
  </div>
  const stale = !!draft && (incomplete || draft.original !== composeReply())
  const reply = draft && !stale && draft.text.trim() ? draft.text : ""

  return <>
    <div hidden={draft?.open}>
      <p className="neg-context">{t("comparing", { count: changes.length, sent: base.sent, revision: base.revision })}</p>
      <div className="neg-context neg-stack">
        <p>{t("strategy.local")}</p>
        <Flags flags={flags.filter(flag => flag.item === null)} rules={ledger.rules} />
      </div>
      <div className="neg-review">
        <aside className="neg-stack">
          <fieldset className="neg-stack neg-sheet" disabled={busy}>
            <h2><Mail aria-hidden="true" />{t("response")}</h2>
            {roleSelector}
            <label className="neg-field">{t("language")}
              <select data-neg-language="" disabled={hasReview} value={replyLocale} onChange={event => {
                setReplyLocale(event.target.value as NegotiationRequest["replyLocale"]); setResponse(undefined); setAdvice(undefined)
              }}>
                <option value="en-GB">{t("english")}</option>
                <option value="ru">{t("russian")}</option>
              </select>
            </label>
            <p className="neg-small">{incomplete ? t("incomplete") : count ? t("points", { count }) : t("choosePosition")}</p>
            <Button type="button" data-neg-reply="" disabled={!count || incomplete} onClick={previewReply}>
              {t("reply")}<ArrowRight data-icon="inline-end" aria-hidden="true" />
            </Button>
            {draft && <Button type="button" variant="outline" data-neg-reopen="" onClick={() => setDraft({ ...draft, open: true })}>{t("reopen")}</Button>}
          </fieldset>
          <RecordRound access={access} base={base} role={role} points={record} reply={reply} source={source} followUp={followUp}
            incomplete={points.some((_, index) => missing(index))} />
          {models ? <fieldset className="neg-sheet neg-stack" disabled={busy} onChange={() => { setResponse(undefined); setAdvice(undefined) }}>
            <h2><Sparkles aria-hidden="true" />{t("assess")}</h2>
            <p className="neg-small">{t("selected", { selected: selected.length, limit: negotiationBatchLimit })}</p>
            <label className="neg-field">{generator("model")}
              <select data-neg-model="" value={route} onChange={event => setRoute(event.target.value)}>
                {!choice && <option value={route} disabled>{generator("choose")}</option>}
                {choices?.map(item => <option key={item.id} value={item.id}>{item.provider} · {item.model}</option>)}
              </select>
            </label>
            {choice?.reasoning && <label className="neg-field">{generator("depth")}
              <select data-neg-depth="" value={depth} onChange={event => setDepth(event.target.value as ReasoningDepth)}>
                {reasoningDepths.map(key => <option value={key} key={key}>{generator(`levels.${key}`)}</option>)}
              </select>
            </label>}
            {pending && <p className="neg-small" role="status">{semantic(pending)}</p>}
            {response?.status === "reviewed" && <p role="status" className="neg-small">
              {t("charged", { model: response.model, cost: (response.pence / 100).toFixed(2) })}
            </p>}
            {response?.status === "preview" ? <div data-neg-request="" className="neg-stack neg-preview">
              <p><strong>{response.provider} · {response.model}</strong><br />{response.origin}</p>
              <p>{generator("terms", { bytes: response.bytes, days: response.retentionDays, cost: (response.maxPence / 100).toFixed(2) })}</p>
              <p>{t("disclosure", { sent: base.sent, count: selected.length })}</p>
              <details>
                <summary>{generator("outbound")}</summary>
                <pre tabIndex={0}>{response.instructions}</pre>
                <pre tabIndex={0}>{response.input}</pre>
              </details>
              <Button type="button" data-neg-confirm="" onClick={() => void request(response.approval)}>{semantic("confirm")}</Button>
            </div> : <>
              {response && response.status !== "reviewed" && <p role="alert" data-neg-review-error={response.status}>
                {["denied", "invalid", "withheld", "empty"].includes(response.status)
                  ? t(`errors.${response.status}`) : semantic(`errors.${response.status}`)}
              </p>}
              {!pending && <Button type="button" data-neg-preview="" variant="outline" disabled={!selected.length || !choice}
                onClick={() => void request()}>{generator("preview")}</Button>}
            </>}
            <p className="neg-small">{t(hasReview ? "limits" : "settings")}</p>
          </fieldset> : <p className="neg-sheet neg-small">{t("manual")}</p>}
          {canAssess ? <Strategy access={access} available={!!choice && hasContext} incomplete={strategyItems.some(missing)}
            result={strategy} update={result => {
              setAdvice(result && { ledger, result })
              if (result?.status === "reviewed") requestAnimationFrame(() =>
                document.getElementById("neg-change-" + strategyItems[0])?.focus())
            }}
            reply={reply} includeReply={checked => { setStrategyLetter(checked ? reply : undefined); setAdvice(undefined) }}
            request={{ revision: base.revision, sent: base.sent, role, route, depth: choice?.reasoning ? depth : "auto",
              previous: ledger.latest, policy: ledger.policy, points: strategyItems.map(index => record[index]),
              reply: strategyLetter === reply ? reply : "", locale }} />
            : models && <p className="neg-sheet neg-small">{t("strategy.permission")}</p>}
        </aside>
        <fieldset className="neg-stack" disabled={busy}>
          {changes.map((change, index) => <NegotiationChange key={index} change={change} index={index}
            base={base} sent={change.clause ? clauses.get(change.clause) : undefined} href={href} source={source || t("sourceDefault")}
            propose={propose} setSharing={setBusy} ai={!!models} point={points[index]}
            update={patch => {
              setAdvice(undefined)
              setPoints(previous => previous.map((point, i) => i === index ? { ...point, ...patch } : point))
            }}
            flags={flags.filter(flag => flag.item === index + 1)} rules={ledger.rules}
            findings={strategy?.status === "reviewed" ? strategy.findings.filter(finding => strategyItems[finding.item - 1] === index) : []}
            strategy={canAssess ? { checked: strategyItems.includes(index), full: strategyItems.length >= negotiationBatchLimit,
              toggle() {
                setStrategyItems(previous => previous.includes(index) ? previous.filter(i => i !== index) : [...previous, index])
                setAdvice(undefined)
              } } : undefined}
            checked={selected.includes(index)} full={selected.length >= negotiationBatchLimit}
            toggle={() => {
              setSelected(previous => previous.includes(index) ? previous.filter(i => i !== index) : [...previous, index])
              setResponse(undefined)
            }} />)}
        </fieldset>
      </div>
    </div>
    {draft?.open && <Draft content={draft.text} stale={stale} context={context} close={text => {
      if (text !== draft.text) { setAdvice(undefined); setStrategyLetter(undefined) }
      setDraft({ ...draft, text, open: false })
    }} />}
  </>
}
