// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useRef, useState } from "react"
import { useLocale, useTranslations } from "next-intl"
import { ArrowUpRight, ChevronDown, History, Plus, ShieldCheck, Trash2 } from "lucide-react"
import { Button } from "./ui/button"
import { contractLink } from "@/lib/contract-links"
import type { HistoryAccess, LedgerResult, NegotiationLedger, PolicyInput, RedLine, RoundSummary, SavedRound } from "@/lib/negotiation-history"

export type LedgerControl = {
  ledger: NegotiationLedger
  history: HistoryAccess
  busy: boolean
  setBusy: (value: boolean) => void
  refresh: () => Promise<void>
}

// Reuse a request id only while retrying the identical submission after a lost response.
export function useLedgerWrite<T extends { id: string }>(access: LedgerControl, submit: (input: T) => Promise<LedgerResult>) {
  const [result, setResult] = useState<LedgerResult>()
  const last = useRef<{ key: string; id: string }>(null)
  const lock = useRef(false)
  async function save(input: Omit<T, "id">) {
    if (lock.current || access.busy) return
    const key = JSON.stringify(input)
    if (last.current?.key !== key) last.current = { key, id: crypto.randomUUID() }
    lock.current = true
    access.setBusy(true)
    setResult(undefined)
    try {
      const outcome = await submit({ ...input, id: last.current.id } as T).catch(() => ({ status: "unavailable" } as const))
      if (outcome.status === "saved") await access.refresh()
      setResult(outcome)
      return outcome
    } finally {
      lock.current = false
      access.setBusy(false)
    }
  }
  return { result, save, clear: () => setResult(undefined) }
}

function RoundDetails({ round, href }: { round: SavedRound; href: string }) {
  const t = useTranslations("negotiation")
  const library = useTranslations("scenarioLibrary")
  return <div className="neg-stack neg-round-detail" data-neg-history-detail={round.number}>
    <div className="neg-line neg-small">
      <a className="neg-link" target="_blank" rel="noopener noreferrer" href={contractLink(href, { revision: round.sent })}>
        {t("sentText", { sent: round.sent })}<ArrowUpRight aria-hidden="true" />
      </a>
      <a className="neg-link" target="_blank" rel="noopener noreferrer" href={contractLink(href, { revision: round.revision })}>
        {t("rounds.working", { revision: round.revision })}<ArrowUpRight aria-hidden="true" />
      </a>
      {t("role")} · {library(round.role)} · {t("rounds.policy", { number: round.policy })}
    </div>
    {round.points.map(({ change, heading, position, original, concession, subject, question, reason, counter, agreed }, index) =>
      <section className="neg-stack neg-recorded" key={index}>
        <div className="neg-actions">
          <h4><bdi>{change.clause ? [change.clause, heading].join(". ") : subject || t("addition", { index: index + 1 })}</bdi></h4>
          <span className="neg-small">{change.kind === "same" ? t("same") :
            <>{t(`kind.${change.kind}`)} · {position ? t(position) : t("rounds.noPosition")}</>}</span>
        </div>
        {change.uncertain && <p className="neg-warning">{t("uncertain")}</p>}
        {change.kind !== "same" && <div className="neg-wording neg-pair">
          <section><h4>{t("sentText", { sent: round.sent })}</h4><blockquote dir="auto">{original || t("absent")}</blockquote></section>
          <section><h4>{t("incomingText")}</h4><blockquote dir="auto">{change.incoming || t("missing")}</blockquote></section>
        </div>}
        {reason && <div><h4>{t("why")}</h4><p dir="auto">{reason}</p></div>}
        {question && <div><h4>{t("ask")}</h4><p dir="auto">{question}</p></div>}
        {counter && <div><h4>{t("wording")}</h4><blockquote dir="auto">{counter}</blockquote></div>}
        <div className="neg-revision">
          <h4>{t(`rounds.concessions.${concession}`)} · {t(agreed ? "rounds.agreed" : "rounds.open")}</h4>
          {agreed && <blockquote dir="auto">{agreed}</blockquote>}
        </div>
      </section>)}
    {round.reply && <details><summary>{t("rounds.savedReply")}</summary><blockquote dir="auto">{round.reply}</blockquote></details>}
  </div>
}

function Timeline({ history, href }: { history: HistoryAccess; href: string }) {
  const t = useTranslations("negotiation.rounds")
  const locale = useLocale()
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" })
  const stamp = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" })
  const [entries, setEntries] = useState<RoundSummary[]>([])
  const [round, setRound] = useState<SavedRound>()
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [pageRequest, setPageRequest] = useState<{ before?: number }>({})
  useEffect(() => {
    const { before } = pageRequest
    let live = true
    history.list(before).catch(() => null).then(page => {
      if (!live) return
      if (page) setEntries(current => before ? [...current.filter(item => item.number >= before), ...page] : page)
      setFailed(!page)
      setLoading(false)
    })
    return () => { live = false }
  }, [history, pageRequest])

  async function open(number: number) {
    if (round?.number === number) return setRound(undefined)
    setLoading(true)
    const result = await history.open(number).catch(() => null)
    setFailed(!result)
    setRound(result ?? undefined)
    setLoading(false)
  }

  const oldest = entries.at(-1)?.number
  return <section className="neg-sheet neg-stack neg-timeline" aria-busy={loading}>
    <h2><History aria-hidden="true" />{t("title")}</h2>
    <p className="neg-small">{t("audience")}</p>
    {entries.length > 0 && <ol>{entries.map(item => <li key={item.number}>
      <button type="button" className="neg-round-entry" data-neg-history-entry={item.number} disabled={loading}
        aria-expanded={round?.number === item.number} onClick={() => void open(item.number)}>
        <span className="neg-stack">
          <strong>{t("number", { number: item.number })} · <bdi>{item.label}</bdi></strong>
          <span><bdi>{item.party}</bdi> · {date.format(new Date(item.date))}</span>
          <span className="neg-small">{t("revisions", { sent: item.sent, revision: item.revision })} · <bdi>{item.author}</bdi> · {stamp.format(new Date(item.savedAt))} UTC</span>
        </span>
        <span className="neg-line">
          <span className="neg-small">{t("counts", { count: item.count, concessions: item.concessions, agreements: item.agreements })}</span>
          <ChevronDown aria-hidden="true" />
        </span>
      </button>
      {round?.number === item.number && <RoundDetails round={round} href={href} />}
    </li>)}</ol>}
    {failed && <p role="alert">{t("loadError")}</p>}
    {loading ? <p role="status">{t("loading")}</p> : oldest && oldest > 1
      ? <Button type="button" variant="outline" data-neg-history-more="" onClick={() => { setLoading(true); setPageRequest({ before: oldest }) }}>{t("more")}</Button>
      : !failed && !entries.length && <p>{t("empty")}</p>}
  </section>
}

function Rules(access: LedgerControl) {
  const { busy, ledger } = access
  const t = useTranslations("negotiation.rounds")
  const [edited, setEdited] = useState<RedLine[]>()
  const [version, setVersion] = useState(ledger.policy)
  const rules = ledger.owner && edited ? edited : ledger.rules
  const { result, save, clear } = useLedgerWrite<PolicyInput>(access, access.history.setRules)
  const stale = !!edited && ledger.policy !== version
  const invalid = rules.some(rule => !rule.value.trim() || rule.kind === "payment" && (!/^[1-9]\d{0,3}$/.test(rule.value) || +rule.value > 3650))
  function update(next?: RedLine[]) {
    clear()
    if (!edited) setVersion(ledger.policy)
    setEdited(next)
  }
  return <fieldset className="neg-sheet neg-stack neg-rules" disabled={busy}>
    <h2><ShieldCheck aria-hidden="true" />{t("policy", { number: ledger.policy })}</h2>
    <p className="neg-small">{t(ledger.owner ? "ruleAudience" : "readOnly")}</p>
    {rules.length === 0 && <p>{t("noRules")}</p>}
    {rules.map(({ kind, value }, i) => <div className="neg-line neg-rule" key={i}>
      <strong>{i + 1}</strong>
      {ledger.owner ? <>
        <label className="neg-field">{t("kind")}
          <select data-neg-rule-kind="" value={kind} onChange={event => update(rules.map((rule, j) => i === j
            ? { kind: event.target.value as RedLine["kind"], value: "" } : rule))}>
            {(["payment", "protect", "avoid", "custom"] as const).map(key => <option key={key} value={key}
              disabled={key === "payment" && kind !== "payment" && rules.some(rule => rule.kind === "payment")}>{t(`types.${key}`)}</option>)}
          </select>
        </label>
        <label className="neg-field neg-grow">{t(`values.${kind}`)}
          <input data-neg-rule-value="" type={kind === "payment" ? "number" : "text"} min={1} max={3650} step={1}
            dir="auto" value={value} autoComplete="off" maxLength={500} required spellCheck={false}
            onChange={event => update(rules.map((rule, j) => i === j ? { ...rule, value: event.target.value } : rule))} />
        </label>
        <Button type="button" variant="ghost" data-neg-rule-remove="" onClick={() => update(rules.filter((_, j) => j !== i))}>
          <Trash2 data-icon="inline-start" aria-hidden="true" />{t("remove")}
        </Button>
      </> : <p>{t(`types.${kind}`)} · <bdi>{value}</bdi></p>}
    </div>)}
    {result?.status === "saved" && <p role="status" data-neg-rules-saved={result.number}>{t("rulesSaved", { number: result.number })}</p>}
    {result && result.status !== "saved" && <p role="alert">{t(`error.${result.status}`)}</p>}
    {stale && <p role="alert">{t("staleRules")}</p>}
    {ledger.owner && <div className="neg-actions">
      <Button type="button" variant="outline" data-neg-rule-add="" disabled={rules.length >= 12} onClick={() => update([...rules,
        { kind: rules.some(rule => rule.kind === "payment") ? "protect" : "payment", value: "" }])}>
        <Plus data-icon="inline-start" aria-hidden="true" />{t("add")}
      </Button>
      {edited && <div className="neg-line">
        <Button type="button" variant="ghost" onClick={() => update()}>{t("discard")}</Button>
        <Button type="button" data-neg-rules-save="" disabled={invalid || stale} onClick={async () => {
          if (!rules.length && !window.confirm(t("clearRules"))) return
          const outcome = await save({ policy: version, rules: rules.map(({ kind, value }) => ({ kind, value: value.trim() })) })
          if (outcome?.status === "saved") setEdited(undefined)
        }}>{t("saveRules")}</Button>
      </div>}
    </div>}
  </fieldset>
}

export function NegotiationHistory({ access, href }: { access: LedgerControl; href: string }) {
  const t = useTranslations("negotiation.rounds")
  const [view, setView] = useState<"history" | "rules">()
  const { ledger, busy } = access
  return <div className="neg-stack neg-history">
    <div className="neg-line">
      <Button type="button" variant="outline" data-neg-history-toggle="" aria-expanded={view === "history"}
        onClick={() => setView(view === "history" ? undefined : "history")}>
        <History data-icon="inline-start" aria-hidden="true" />{t("title")} · {ledger.latest}
      </Button>
      <Button type="button" variant="outline" data-neg-rules-toggle="" aria-expanded={view === "rules"}
        onClick={() => setView(view === "rules" ? undefined : "rules")}>
        <ShieldCheck data-icon="inline-start" aria-hidden="true" />{t("rulesTitle")} · {ledger.rules.length}
      </Button>
      <Button type="button" variant="ghost" data-neg-refresh="" disabled={busy} onClick={async () => {
        access.setBusy(true)
        try { await access.refresh() } finally { access.setBusy(false) }
      }}>{t("refresh")}</Button>
    </div>
    {view === "history" && <Timeline key={ledger.latest} history={access.history} href={href} />}
    <div hidden={view !== "rules"}><Rules {...access} /></div>
  </div>
}
