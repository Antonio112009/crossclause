// SPDX-License-Identifier: AGPL-3.0-only
import { useMemo, useRef, useState } from "react"
import { useTranslations } from "next-intl"
import { ArrowUpRight, CircleAlert, LockKeyhole, UsersRound } from "lucide-react"
import { Button } from "./ui/button"
import { noteSelectionLimit } from "@/lib/clause-notes"
import { proposalExplanationLimit, proposalReplacementLimit } from "@/lib/clause-proposals"
import { rationaleReferenceLimit } from "@/lib/clause-rationale"
import { diffClauseWording } from "@/lib/clause-wording-diff"
import { contractLink, proposalHistoryLink } from "@/lib/contract-links"
import { isClauseId } from "@/lib/contract"
import type { NegotiationBase, NegotiationClause, NegotiationFinding, NegotiationOffer, NegotiationProps, ReturnChange } from "@/lib/negotiation"

export type ReplyPoint = {
  subject?: string
  position: "" | "accept" | "decline" | "clarify" | "counter"
  finding?: NegotiationFinding
  model?: string
  question?: string
  reason?: string
  counter?: string
}
type Row = {
  change: ReturnChange
  index: number
  base: NegotiationBase
  sent?: NegotiationClause
  href: string
  source: string
  point: ReplyPoint
  propose: NegotiationProps["propose"]
  setSharing: (value: boolean) => void
  ai: boolean
  checked: boolean
  full: boolean
  update: (patch: Partial<ReplyPoint>) => void
  toggle: () => void
}

function Wording({ sent, change, base }: Pick<Row, "sent" | "change" | "base">) {
  const t = useTranslations("negotiation")
  const incoming = change.incoming
  const original = sent?.text || ""
  const diff = useMemo(() => diffClauseWording(original, incoming), [original, incoming])
  return <>
    <div className="neg-pair neg-wording">
      <section data-neg-before="">
        <h4>{t("sentText", { sent: base.sent })}</h4>
        {!original ? <p className="neg-small">{t("absent")}</p> :
          <blockquote dir="auto">{diff?.map((part, i) => part.added ? null : part.removed
            ? <del key={i}>{part.value}</del> : part.value) ?? original}</blockquote>}
      </section>
      <section data-neg-after="">
        <h4>{t("incomingText")}</h4>
        {!incoming ? <p className="neg-small">{t("missing")}</p> :
          <blockquote dir="auto">{diff?.map((part, i) => part.removed ? null : part.added
            ? <ins key={i}>{part.value}</ins> : part.value) ?? incoming}</blockquote>}
      </section>
    </div>
    {sent?.conflict && <div className="neg-warning" data-neg-conflict="">
      <strong className="neg-line"><CircleAlert aria-hidden="true" />{t("conflict", { revision: base.revision })}</strong>
      <p dir="auto">{sent.current ?? t("gone")}</p>
    </div>}
  </>
}

function Assessment({ finding, model, index }: { finding: NegotiationFinding; model?: string; index: number }) {
  const t = useTranslations("negotiation")
  return <section className="neg-assessment neg-stack" tabIndex={-1} id={"neg-analysis-" + index} data-neg-analysis={finding.severity}>
    <div className="neg-actions">
      <h4 className="neg-line"><LockKeyhole aria-hidden="true" />{t("internal")} · {model}</h4>
      <strong data-risk={finding.severity}>{t(`severity.${finding.severity}`)}</strong>
    </div>
    <dl className="neg-pair">
      {(["purpose", "rationale", "ourRisk", "theirRisk"] as const).map(key => <div key={key}>
        <dt>{t(key)}</dt><dd dir="auto">{finding[key]}</dd>
      </div>)}
    </dl>
    <p><strong>{t("suggestion")}</strong> <bdi>{finding.counter || t("noCounter")}</bdi></p>
    <p><strong>{t("ask")}</strong> <bdi>{finding.question}</bdi></p>
  </section>
}

function Share({ sent, base, change, point, source, href, propose, setSharing }: Row & { sent: NegotiationClause }) {
  const t = useTranslations("negotiation")
  const [offer, setOffer] = useState<NegotiationOffer>()
  const [result, setResult] = useState<Awaited<ReturnType<Row["propose"]>>>()
  const lock = useRef(false)
  const replacement = point.position === "accept" ? change.incoming : point.counter ?? ""
  if (result?.status === "saved") return <p data-neg-saved="" role="status" className="neg-small">
    {t("proposalSaved", { number: result.number })} {isClauseId(sent.id) &&
      <a className="neg-link" target="_blank" rel="noopener noreferrer" href={proposalHistoryLink(href, sent.id, base.revision, result.number)}>
        {t("history")}<ArrowUpRight aria-hidden="true" /></a>}
  </p>
  if (point.position !== "accept" && point.position !== "counter") return null
  if (change.kind !== "replace" || sent.conflict || change.uncertain || sent.text.length > noteSelectionLimit ||
      !replacement.trim() || replacement === sent.text || replacement.length > proposalReplacementLimit ||
      change.incoming.length > proposalReplacementLimit || [sent.text, change.incoming, replacement].some(value => /[\r\n]/.test(value))) {
    return <p className="neg-small">{t("manualShare")}</p>
  }
  const current = offer && offer.replacement === replacement
  if (!current) return <Button type="button" variant="outline" data-neg-share="" onClick={() => {
    setOffer({ id: crypto.randomUUID(), sent: base.sent, revision: base.revision, clause: sent.clause,
      incoming: change.incoming, replacement, source, reason: point.position === "accept" ? t("acceptReason")
        : point.reason?.trim() || t("counterReason") })
    setResult(undefined)
  }}><UsersRound data-icon="inline-start" aria-hidden="true" />{t("share")}</Button>

  async function save(input: NegotiationOffer) {
    if (lock.current) return
    lock.current = true
    setSharing(true)
    try { setResult(await propose(input)) }
    catch { setResult({ status: "unavailable" }) }
    finally { setSharing(false); lock.current = false }
  }

  return <section className="neg-sharing neg-stack">
    <h4>{t("shareTitle")}</h4>
    <p className="neg-small">{t("shareHelp")}</p>
    <blockquote dir="auto">{replacement}</blockquote>
    <label className="neg-field">{t("reference")}
      <input type="text" autoComplete="off" spellCheck={false} data-neg-source="" value={offer.source}
        maxLength={rationaleReferenceLimit} onChange={event => setOffer({ ...offer, source: event.target.value })} />
    </label>
    <label className="neg-field">{t("reason")}
      <textarea spellCheck={false} data-neg-reason="" rows={2} value={offer.reason}
        maxLength={proposalExplanationLimit} onChange={event => setOffer({ ...offer, reason: event.target.value })} />
    </label>
    {result && <p role="alert">{t(`proposalError.${result.status}`)}</p>}
    <div className="neg-line">
      <Button type="button" data-neg-save="" disabled={!offer.source.trim() || !offer.reason.trim()}
        onClick={() => void save(offer)}>{t("save")}</Button>
      <Button type="button" variant="ghost" onClick={() => setOffer(undefined)}>{t("cancel")}</Button>
    </div>
  </section>
}

export function NegotiationChange(row: Row) {
  const { change, sent, base, point, href, index, checked, toggle, ai, full, update } = row
  const t = useTranslations("negotiation")
  return <article className="neg-sheet neg-stack" data-neg-change={change.kind}>
    <div className="neg-actions">
      <h3>{sent && isClauseId(sent.id)
        ? <a target="_blank" rel="noopener noreferrer" href={contractLink(href, { clause: sent.id, revision: base.sent })}>
          <bdi>{sent.clause}. {sent.heading}</bdi> <ArrowUpRight aria-hidden="true" />
        </a> : t("addition", { index: index + 1 })}</h3>
      {ai && !point.finding && <label className="neg-line neg-check">
        <input type="checkbox" data-neg-selected="" disabled={full && !checked} checked={checked} onChange={toggle} />
        {t("include")}
      </label>}
    </div>
    <p className={change.uncertain ? "neg-warning" : "neg-small"}>
      {t(`kind.${change.kind}`)}{change.uncertain && <> · {t("uncertain")}</>}
    </p>
    <Wording sent={sent} base={base} change={change} />
    {point.finding && <Assessment finding={point.finding} model={point.model} index={index} />}
    <div className="neg-answer neg-stack">
      <label className="neg-field">{t("position")}
        <select data-neg-position="" value={point.position}
          onChange={event => update({ position: event.target.value as ReplyPoint["position"] })}>
          <option value="">{t("omit")}</option>
          {(["accept", "decline", "clarify", "counter"] as const).map(key => <option key={key} value={key}>{t(key)}</option>)}
        </select>
      </label>
      {point.position && !sent && <label className="neg-field">{t("subject")}
        <input type="text" data-neg-subject="" required maxLength={200} dir="auto" autoComplete="off"
          value={point.subject ?? ""} onChange={event => update({ subject: event.target.value })} />
      </label>}
      {(point.position === "counter" || point.position === "decline") && <label className="neg-field">{t("why")}
        <textarea data-neg-why="" required rows={2} spellCheck={false} dir="auto" value={point.reason ?? ""}
          onChange={event => update({ reason: event.target.value })} />
      </label>}
      {point.position === "counter" && <label className="neg-field">{t("wording")}
        <textarea data-neg-counter="" required rows={3} spellCheck={false} dir="auto" value={point.counter ?? ""}
          onChange={event => update({ counter: event.target.value })} />
      </label>}
      {point.position === "clarify" && <label className="neg-field">{t("ask")}
        <textarea data-neg-question="" required rows={2} spellCheck={false} dir="auto" value={point.question ?? ""}
          onChange={event => update({ question: event.target.value })} />
      </label>}
      {sent ? <Share {...row} sent={sent} /> : (point.position === "accept" || point.position === "counter") &&
        <p className="neg-small">{t("manualShare")}</p>}
    </div>
  </article>
}
