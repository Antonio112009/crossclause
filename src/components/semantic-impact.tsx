// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useEffect, useRef, useState, useTransition } from "react"
import { ArrowUpRight, Check, ChevronDown, Sparkles, X } from "lucide-react"
import { useLocale, useTranslations } from "next-intl"
import { decideSemanticLink, inspectSemanticImpact } from "@/app/workspace/proposal-impact"
import { Button } from "@/components/ui/button"
import { proposalKey, type ProposalImpactResult, type ProposalLocation } from "@/lib/proposal-impact"
import type { SemanticDecisionResult, SemanticEdit, SemanticImpactResult, SemanticRequest } from "@/lib/semantic-impact"
import "./semantic-impact.css"

type Props = {
  organisationId: string
  actorId: string
  edits: readonly SemanticEdit[]
  recorded?: Extract<ProposalImpactResult, { status: "ready" }>
  onConfirmed: () => void
}
type Quote = Extract<SemanticImpactResult, { status: "preview" }>
type Review = Extract<SemanticImpactResult, { status: "analysed" }>
const money = (pence: number) => "£" + (pence / 100).toFixed(2)

function Disclosure({ quote, recorded, edits }: Pick<Props, "recorded" | "edits"> & { quote: Quote }) {
  const t = useTranslations("proposalImpact.semantic")
  const m = useTranslations("memoryDashboard")
  const model = useTranslations("modelChat")
  const contracts = new Map<string, ProposalLocation>()
  for (const { location } of edits) {
    const row = recorded?.locations.find(r => r.projectId === location.projectId && r.contractId === location.contractId)
    if (row) contracts.set(row.projectId + "/" + row.contractId, row)
  }
  return <>
    <div className="si-line" role="status">
      <strong>{t("maximum")}</strong><strong data-si-cost="">{money(quote.maxPence)}</strong>
    </div>
    <div>
      <p>{t("scope", { clauses: quote.clauses, candidates: quote.candidates })}</p>
      {[...contracts].map(([key, row]) => <p key={key} className="pi-meta"><bdi>{row.contract}</bdi> · r{row.revision}</p>)}
    </div>
    <div>
      <strong><bdi>{quote.provider}</bdi> · <bdi>{quote.model}</bdi> · {model(quote.depth)}</strong>
      <p className="pi-meta"><bdi>{quote.origin}</bdi> · {m("retention", { bytes: quote.bytes, days: quote.retentionDays })}</p>
      <details>
        <summary><ChevronDown size={14} aria-hidden="true" />{m("payload")}</summary>
        <pre data-si-payload="" tabIndex={0}>{quote.instructions}{"\n\n"}{quote.input}</pre>
      </details>
    </div>
  </>
}

function ClauseLink({ row }: { row: ProposalLocation }) {
  return <a href={row.href} target="_blank" rel="noopener noreferrer" className="pi-link">
    <bdi>{row.contract} · r{row.revision} · § {row.number} {row.title}</bdi> <ArrowUpRight size={13} aria-hidden="true" />
  </a>
}

type Decision = "confirm" | "reject"
type FindingsProps = Pick<Props, "organisationId" | "recorded"> & {
  review: Review
  decisions: Record<string, SemanticDecisionResult>
  saving?: string
  decide: (finding: Review["findings"][number], decision: Decision) => void
}

function Findings({ review, organisationId, recorded, decisions, decide, saving }: FindingsProps) {
  const t = useTranslations("proposalImpact.semantic")
  const passages = new Map(review.passages.map(row => [row.key, row]))
  // A recorded path may leave an edited contract and come back via a
  // different project. Keep that information out of the model request.
  if (!recorded) return null
  const known = new Set(recorded.locations.map(proposalKey))
  const findings = review.findings.filter(item => decisions[item.target]?.status === "confirmed" ||
    !known.has(proposalKey(passages.get(item.target)!)))
  return <>
    <div role="status">
      <strong>{findings.length ? t("found", { count: findings.length }) : t("none")}</strong>
      <p className="pi-meta"><bdi>{review.model}</bdi> · <span data-si-cost="">{t("charged", { cost: money(review.pence) })}</span></p>
      {!!findings.length && <p className="pi-meta">{t("private")}</p>}
    </div>
    {findings.map((finding, index) => {
      const change = review.changes.find(item => item.id === finding.edit)!
      const edited = passages.get(change.key)!
      const affected = passages.get(finding.target)!
      const reply = decisions[finding.target]
      const decision = finding.rejected ? "rejected" : reply?.status
      const onMap = reply?.status === "confirmed" && recorded.links.some(edge => edge.semantic?.id === reply.id)
      const done = decision === "confirmed" || decision === "rejected"
      const map = `/workspace/${organisationId}/projects/${affected.projectId}/map?` +
        new URLSearchParams({ contract: affected.contractId, clause: affected.clause })
      return <details data-si-finding={finding.target} key={finding.target} open={index === 0}>
        <summary><ChevronDown size={15} aria-hidden="true" />
          <span><strong><bdi>§ {affected.number} {affected.title}</bdi> {t("dependsOn")} <bdi>§ {edited.number} {edited.title}</bdi></strong>
            {done && <span className="si-outcome" data-si-decision={decision}>{t(decision)}</span>}
            <span className="si-effect" dir="auto">{finding.effect}</span>
          </span>
        </summary>
        <div className="si-comparison">
          <div>
            <span className="pi-meta">{t("source")}</span>
            <div><ClauseLink row={edited} /></div>
            <div className="pi-change"><p dir="auto"><del>{change.original}</del>{" "}<ins>{change.replacement}</ins></p></div>
          </div>
          <div>
            <span className="pi-meta">{t("target")}</span>
            <div><ClauseLink row={affected} /></div>
            <blockquote dir="auto">{finding.quote}</blockquote>
          </div>
        </div>
        <p className="pi-advice"><strong>{t("reason")}</strong> <bdi>{finding.reason}</bdi></p>
        <p className="pi-advice"><strong>{t("check")}</strong> <bdi>{finding.check}</bdi></p>
        <div className="si-decision">
          <div role="status">
            {saving === finding.target ? t("saving") : decision === "confirmed" && !onMap ? t("notOnMap") :
              done ? t(decision + "Detail") :
              decision && t("decisionError." + decision)}
          </div>
          {onMap && <a className="pi-link" href={map} target="_blank" rel="noopener noreferrer">
            {t("map")} <ArrowUpRight size={13} aria-hidden="true" />
          </a>}
          {(!decision || decision === "unavailable") && <div className="si-actions" role="group"
            aria-label={t("decide", { affected: affected.number, edited: edited.number })}>
            <Button variant="outline" size="sm" type="button" data-si-action="confirm" disabled={!!saving}
              onClick={() => decide(finding, "confirm")}>
              <Check data-icon="inline-start" aria-hidden="true" />{t("confirm")}
            </Button>
            <Button variant="ghost" size="sm" type="button" data-si-action="reject" disabled={!!saving}
              onClick={() => decide(finding, "reject")}>
              <X data-icon="inline-start" aria-hidden="true" />{t("reject")}
            </Button>
          </div>}
        </div>
      </details>
    })}
  </>
}

export function SemanticImpact({ organisationId, actorId, edits, recorded, onConfirmed }: Props) {
  const t = useTranslations("proposalImpact.semantic")
  const locale = useLocale() === "ru" ? "ru" : "en-GB"
  const title = useRef<HTMLElement>(null)
  const [pending, start] = useTransition()
  const [result, setResult] = useState<SemanticImpactResult>()
  const [decisions, setDecisions] = useState<Record<string, SemanticDecisionResult>>({})
  const [saving, setSaving] = useState<string>()
  const focusAfterSave = useRef<string | undefined>(undefined)
  useEffect(() => {
    if (!recorded || saving || !focusAfterSave.current) return
    const card = title.current?.closest("section")?.querySelector<HTMLElement>(
      `[data-si-finding="${CSS.escape(focusAfterSave.current)}"] summary`)
    if (card) card.focus()
    else title.current?.focus()
    focusAfterSave.current = undefined
  }, [recorded, saving])
  const quote = result?.status === "preview" ? result : undefined
  const error = result && result.status !== "preview" && result.status !== "analysed" ? result : undefined
  const status = pending ? (quote ? "running" : "pricing") : result?.status ?? "idle"

  function close() {
    if (saving) return
    title.current?.focus({ preventScroll: true })
    setResult(undefined)
    setDecisions({})
  }
  async function decide(finding: Review["findings"][number], decision: Decision) {
    if (saving || finding.rejected) return
    setSaving(finding.target)
    const reply = await decideSemanticLink(organisationId, actorId, finding.ticket, decision)
      .catch(() => ({ status: "unavailable" as const }))
    focusAfterSave.current = finding.target
    setDecisions(current => ({ ...current, [finding.target]: reply }))
    setSaving(undefined)
    if (reply.status === "confirmed") onConfirmed()
  }
  function run(approval?: string) {
    if (pending) return
    title.current?.focus({ preventScroll: true })
    // The surrounding proposal may also carry private explanations or evidence.
    const request: SemanticRequest = {
      locale,
      edits: edits.map(({ location: { projectId, contractId, revision, clause }, original, replacement }) =>
        ({ location: { projectId, contractId, revision, clause }, original, replacement })),
    }
    start(async () => {
      const reply = await inspectSemanticImpact(organisationId, actorId, request, approval)
        .catch(() => ({ status: approval ? "uncertain" as const : "unavailable" as const }))
      setResult(reply)
    })
  }
  return <section className="pi-section si-review" aria-label={t("title")} data-semantic-impact={status}
    onKeyDown={event => {
      if (event.key !== "Escape" || event.nativeEvent.isComposing || (!pending && !result)) return
      event.preventDefault()
      event.stopPropagation()
      if (!pending) close()
    }}>
    <div className="pi-heading"><Sparkles size={16} aria-hidden="true" />
      <strong tabIndex={-1} ref={title}>{t("title")}</strong>
    </div>
    {!result && !pending && <p className="pi-meta">{t("hint")}</p>}
    {pending && <p role="status">{t(quote ? "running" : "pricing")}</p>}
    {!pending && quote && <Disclosure quote={quote} recorded={recorded} edits={edits} />}
    {!pending && result?.status === "analysed" && <Findings review={result} organisationId={organisationId}
      recorded={recorded} decisions={decisions} decide={decide} saving={saving} />}
    {!pending && error && <div role="status">
      <p>{t("error." + error.status)}</p>
      {error.pence !== undefined && <strong data-si-cost="">{t("charged", { cost: money(error.pence) })}</strong>}
    </div>}
    {!pending && <div className="si-actions">
      {!result || error ? <Button variant="outline" size="sm" type="button" data-si-action="preview" onClick={() => run()}>
        {t(error ? "retry" : "preview")}
      </Button> : quote && <Button size="sm" type="button" data-si-action="send" onClick={() => run(quote.approval)}>
        {t("send", { cost: money(quote.maxPence) })}
      </Button>}
      {result && <Button variant="ghost" size="sm" type="button" data-si-action="close" disabled={!!saving} onClick={close}>
        {t(quote ? "cancel" : "close")}
      </Button>}
    </div>}
  </section>
}
