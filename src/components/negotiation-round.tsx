// SPDX-License-Identifier: AGPL-3.0-only
import { useState } from "react"
import { useTranslations } from "next-intl"
import { BookPlus, Check } from "lucide-react"
import { Button } from "./ui/button"
import { useLedgerWrite, type LedgerControl } from "./negotiation-history"
import { Flags } from "./negotiation-strategy"
import { localWarnings } from "@/lib/negotiation-warnings"
import type { ReplyPoint } from "./negotiation-change"
import type { NegotiationBase, ReturnChange } from "@/lib/negotiation"
import type { RoundInput, RoundPoint } from "@/lib/negotiation-history"

// Only include the current outward position and deliberate records. A previous
// counter, an unused AI suggestion or its internal rationale must stay private.
export function roundPoint(change: ReturnChange, point: ReplyPoint): RoundPoint {
  const { position } = point
  return {
    change, position, concession: point.concession ?? "none", agreed: point.agreed?.trim() ?? "",
    subject: position && !change.clause ? point.subject?.trim() ?? "" : "",
    reason: position === "counter" || position === "decline" ? point.reason?.trim() ?? "" : "",
    counter: position === "counter" ? point.counter?.trim() ?? "" : "",
    question: position === "clarify" ? point.question?.trim() ?? "" : "",
  }
}

type RecordProps = {
  access: LedgerControl
  base: NegotiationBase
  role: RoundInput["role"]
  source: string
  points: RoundPoint[]
  incomplete: boolean
  reply: string
  followUp: () => void
}

export function RecordRound({ access, base, role, source, points, incomplete, reply, followUp }: RecordProps) {
  const t = useTranslations("negotiation.rounds")
  const [open, setOpen] = useState(false)
  const [label, setLabel] = useState(source)
  const [party, setParty] = useState("")
  const [date, setDate] = useState("")
  const [included, setIncluded] = useState<string>()
  const [confirmed, setConfirmed] = useState<string[]>([])
  const [submitted, setSubmitted] = useState<string>()
  const { result, save, clear } = useLedgerWrite<RoundInput>(access, access.history.save)
  const { ledger, busy } = access
  const include = !!reply && included === reply
  const changed = new Set(points.map(point => point.change.clause))
  const available = base.clauses.filter(({ clause, text }) => !changed.has(clause) && text.trim() && text.length <= 2000)
  const additions: RoundPoint[] = available.filter(item => confirmed.includes(item.id)).map(({ clause, text }) => ({
    change: { clause, incoming: text, kind: "same", uncertain: false },
    agreed: text, concession: "none", position: "", subject: "", reason: "", question: "", counter: "",
  }))
  const all = [...points, ...additions]
  const flags = additions.length ? localWarnings({ ledger, base, role, points: additions, reply: "" })
    .filter(flag => flag.source === "agreed" || flag.kind === "custom") : []
  const entry = { revision: base.revision, sent: base.sent, role, label: label.trim(), party: party.trim(), date,
    points: all, reply: include ? reply : "" }
  if (result?.status === "saved") return <div className="neg-sheet neg-stack">
    <p className="neg-line" role="status" data-neg-record-saved={result.number}><Check aria-hidden="true" />{t("saved", { number: result.number })}</p>
    {(incomplete || submitted !== JSON.stringify(entry)) && <p className="neg-warning" role="status">{t("edited")}</p>}
    <Button type="button" variant="outline" disabled={busy} data-neg-follow-up="" onClick={() => {
      clear()
      setLabel("")
      setIncluded(undefined)
      setConfirmed([])
      setSubmitted(undefined)
      followUp()
    }}>{t("correction")}</Button>
  </div>
  return <fieldset className="neg-sheet neg-stack" disabled={busy}>
    <Button type="button" variant="outline" data-neg-record-toggle="" aria-expanded={open} onClick={() => {
      if (!date) {
        const now = new Date()
        setDate(new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10))
      }
      setOpen(!open)
    }}><BookPlus data-icon="inline-start" aria-hidden="true" />{t("record")}</Button>
    {open && <>
      <p>{t("share")}</p>
      <label className="neg-field">{t("label")}
        <input data-neg-label="" required autoComplete="off" value={label} maxLength={200} dir="auto"
          onChange={event => setLabel(event.target.value)} />
      </label>
      {label.trim().length > 200 && <p className="neg-warning">{t("longLabel")}</p>}
      <label className="neg-field">{t("party")}
        <input data-neg-party="" required autoComplete="off" value={party} maxLength={200} dir="auto"
          onChange={event => setParty(event.target.value)} />
      </label>
      <label className="neg-field">{t("date")}
        <input type="date" data-neg-date="" required value={date} onChange={event => setDate(event.target.value)} />
      </label>
      {available.length > 0 ? <details data-neg-confirmations="">
        <summary>{t("confirmations")}</summary>
        <div className="neg-stack">
          <p className="neg-small">{t("confirmationsHelp")}</p>
          {available.map(item => <label className="neg-field" key={item.id}>
            <span className="neg-line neg-check">
              <input type="checkbox" data-neg-confirm-clause={item.clause} checked={confirmed.includes(item.id)}
                onChange={event => setConfirmed(event.target.checked ? [...confirmed, item.id] : confirmed.filter(id => id !== item.id))} />
              <bdi>{item.clause}. {item.heading}</bdi>
            </span>
            <span className="neg-small whitespace-pre-wrap font-normal" dir="auto">{item.text}</span>
          </label>)}
        </div>
      </details> : !points.length && <p className="neg-warning">{t("noTerms")}</p>}
      <Flags flags={flags} rules={ledger.rules} />
      <p className="neg-small">{t("counts", { count: points.length, concessions: points.filter(point => point.concession !== "none").length,
        agreements: all.filter(point => point.agreed).length })}</p>
      {reply && <label className="neg-line neg-check">
        <input data-neg-include-reply="" type="checkbox" checked={include} disabled={reply.length > 24000}
          onChange={event => setIncluded(event.target.checked ? reply : undefined)} />{t("includeReply")}
      </label>}
      {reply.length > 24000 && <p className="neg-warning">{t("longReply")}</p>}
      {incomplete && <p className="neg-warning">{t("incomplete")}</p>}
      {!all.length && !!available.length && <p className="neg-warning">{t("pickTerm")}</p>}
      {all.length > 128 && <p className="neg-warning">{t("tooMany")}</p>}
      {result && <p role="alert" data-neg-record-error={result.status}>{t(`error.${result.status}`)}</p>}
      <Button type="button" data-neg-record-save="" disabled={incomplete || !entry.label || entry.label.length > 200 || !entry.party || !date || !all.length || all.length > 128}
        onClick={() => {
          setSubmitted(JSON.stringify(entry))
          void save({ ...entry, previous: ledger.latest, policy: ledger.policy })
        }}>{t("save")}</Button>
    </>}
  </fieldset>
}
