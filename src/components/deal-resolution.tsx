// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useId, useLayoutEffect, useRef, useState } from "react"
import { useTranslations } from "next-intl"
import { Check, FilePenLine, Sparkles } from "lucide-react"
import { EditComparison } from "./agent-edit-cards"
import { ProposalImpact } from "@/components/proposal-impact"
import type { Evidence } from "./deal-source"
import { Button } from "./ui/button"
import { proposalExplanationLimit } from "@/lib/clause-proposals"
import { dealTargets, type DealDecision, type DealPlan, type DealReport, type DealSaved } from "@/lib/deal-consistency"

type Props = {
  report: DealReport
  revision: number
  sources: Evidence[]
  busy: boolean
  plan: (selected: number[], approval?: string) => Promise<DealPlan>
  decide: (input: DealDecision) => Promise<DealSaved>
}

function Disclosure({ preview, replay = false }: { preview: Extract<DealPlan, { status: "preview" }>; replay?: boolean }) {
  const t = useTranslations("dealResolution")
  const generator = useTranslations("companyExperience.generator")
  const heading = useRef<HTMLHeadingElement>(null)
  useLayoutEffect(() => {
    if (!replay) heading.current?.focus()
  }, [replay])
  return <div className="deal-disclosure deal-resolution-request"
    data-deal-plan-request={replay ? undefined : ""} data-deal-replay-request={replay ? "" : undefined}>
    <h4 ref={heading} tabIndex={-1}>{t(replay ? "recheck" : "preview")}</h4>
    <p>{t(replay ? "recheckNotice" : "requestNotice")}</p>
    <div>
      <p><strong>{preview.provider} · {preview.model} · {generator(`levels.${preview.depth}`)}</strong> · {preview.origin}</p>
      <p>{generator("terms", { bytes: preview.bytes, days: preview.retentionDays, cost: (preview.maxPence / 100).toFixed(2) })}</p>
    </div>
    <details className="deal-details">
      <summary>{generator("outbound")}</summary>
      <pre tabIndex={0}>{preview.instructions}</pre>
      <pre tabIndex={0}>{preview.input}</pre>
    </details>
  </div>
}

function Proposal({ answer, sources, report, revision, busy, decide }: Pick<Props, "sources" | "report" | "revision" | "busy" | "decide"> & {
  answer: Extract<DealPlan, { status: "planned" }>
}) {
  const t = useTranslations("dealResolution")
  const semantic = useTranslations("semanticReview")
  const deal = useTranslations("deal")
  const agent = useTranslations("agentEdits")
  const [rejecting, setRejecting] = useState(false)
  const [reason, setReason] = useState("")
  const [decision, setDecision] = useState<DealSaved>()
  const [pending, setPending] = useState(false)
  const lock = useRef(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const outcome = useRef<HTMLParagraphElement>(null)
  const sharing = useId()
  const { proposal } = answer
  useLayoutEffect(() => {
    if (decision) outcome.current?.focus()
  }, [decision])

  async function submit(input: DealDecision) {
    if (lock.current || busy) return
    lock.current = true
    setPending(true)
    const result = await decide(input).catch(() => ({ status: "uncertain" as const }))
    setDecision(result)
    setPending(false)
    lock.current = false
  }

  function cancel() {
    setRejecting(false)
    setReason("")
    requestAnimationFrame(() => trigger.current?.focus())
  }

  if (!proposal || (decision?.status === "saved" && decision.revision !== null)) return null
  const { ticket, edits, replay } = proposal
  return <>
    {edits.map(edit => {
      const finding = report.findings[edit.finding - 1]
      return <article key={edit.id} className="deal-item" data-deal-edit-id={edit.finding}>
        <h4 dir="auto">{edit.label}</h4>
        <p className="deal-caption">
          <a href={"#deal-source-" + finding.source}>
            {deal("reference", { number: finding.source })} · <bdi>{sources[finding.source - 1].label}</bdi>
          </a> · <bdi>{finding.term}</bdi>
        </p>
        <EditComparison edit={edit} />
      </article>
    })}
    {decision ? decision.status === "saved"
      ? <p ref={outcome} role="status" tabIndex={-1} data-deal-rejected="">{semantic("rejected")}</p>
      : <p ref={outcome} role="alert" tabIndex={-1} data-deal-resolution-error={decision.status}>
        {t(`decision.${decision.status}`)}
      </p>
      : <>
        {!rejecting && <ProposalImpact edits={edits} revision={revision} />}
        <p className="deal-caption" id={sharing}>{semantic("sharing")}</p>
        {pending && <p role="status">{semantic("saving")}</p>}
        {rejecting ? <div className="deal-stack" onKeyDown={event => {
          if (event.key === "Escape" && !event.nativeEvent.isComposing && !pending) cancel()
        }}>
          <label className="deal-field">{agent("reason")}
            <textarea data-deal-reason="" required autoFocus rows={3} maxLength={proposalExplanationLimit}
              value={reason} disabled={busy || pending} onChange={event => setReason(event.target.value)} />
          </label>
          <div className="deal-row">
            <Button type="button" data-deal-reject-confirm="" disabled={!reason.trim() || busy || pending}
              aria-describedby={sharing} onClick={() => void submit({ ticket, action: "reject", reason: reason.trim() })}>
              {agent("confirmRejection")}
            </Button>
            <Button type="button" variant="ghost" disabled={busy || pending} onClick={cancel}>{deal("cancel")}</Button>
          </div>
        </div> : <>
          {replay ? <Disclosure preview={replay} replay /> : <p className="deal-caption">{t("noPreview")}</p>}
          <div className="deal-row">
            {replay && <Button type="button" data-deal-accept-recheck="" disabled={busy || pending}
              aria-describedby={sharing} onClick={() => void submit({ ticket, action: "accept", replayApproval: replay.approval })}>
              <Sparkles data-icon="inline-start" aria-hidden="true" />{t("acceptReplay", { cost: (replay.maxPence / 100).toFixed(2) })}
            </Button>}
            <Button type="button" data-deal-accept="" variant={replay ? "outline" : "default"} disabled={busy || pending}
              aria-describedby={sharing} onClick={() => void submit({ ticket, action: "accept" })}>
              <Check data-icon="inline-start" aria-hidden="true" />{t("accept")}
            </Button>
            <Button type="button" data-deal-reject="" ref={trigger} variant="ghost" disabled={busy || pending}
              aria-describedby={sharing} onClick={() => setRejecting(true)}>{semantic("reject")}</Button>
          </div>
        </>}
      </>}
  </>
}

export function DealResolution({ report, sources, revision, busy, plan, decide }: Props) {
  const t = useTranslations("dealResolution")
  const deal = useTranslations("deal")
  const semantic = useTranslations("semanticReview")
  const [selected, setSelected] = useState<number[]>([])
  const [answer, setAnswer] = useState<DealPlan>()
  const [pending, setPending] = useState<"preparing" | "sending">()
  const lock = useRef(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const error = useRef<HTMLParagraphElement>(null)
  const title = useId()
  useLayoutEffect(() => {
    if (answer?.status === "planned") heading.current?.focus()
    else if (answer) error.current?.focus()
  }, [answer])

  async function prepare(approval?: string) {
    if (lock.current || busy || !selected.length) return
    lock.current = true
    setPending(approval ? "sending" : "preparing")
    const result = await plan(selected, approval)
      .catch(() => ({ status: approval ? "uncertain" as const : "unavailable" as const }))
    setAnswer(result)
    setPending(undefined)
    lock.current = false
  }

  function reset() {
    setAnswer(undefined)
    heading.current?.focus()
  }

  const targets = dealTargets(report.findings, sources.map(source => source.input))
  if (!report.resolution || !targets.length) return report.findings.some(item => item.status === "conflict")
    ? <p className="deal-caption">{t("eligibility")}</p> : null
  const preview = answer?.status === "preview" ? answer : undefined
  const planned = answer?.status === "planned" ? answer : undefined
  const blocked = busy || !!pending
  return <section className="deal-sheet deal-stack deal-resolution" data-deal-resolve="" aria-labelledby={title}>
    <div className="deal-row deal-space">
      <h3 id={title} ref={heading} tabIndex={-1} className="deal-row">
        <FilePenLine aria-hidden="true" />
        {planned ? planned.proposal ? semantic("set", { count: planned.proposal.edits.length }) : t("clarify") : t("title")}
      </h3>
      {planned && <p className="deal-caption">{t("charged", { model: planned.model, cost: (planned.pence / 100).toFixed(2) })}</p>}
    </div>
    {pending && <p role="status">{semantic(pending)}</p>}
    {planned ? <>
      <p data-deal-summary="" dir="auto">{planned.summary}</p>
      {planned.proposal ? <Proposal answer={planned} sources={sources} report={report} revision={revision} busy={busy} decide={decide} />
        : <div><Button type="button" variant="outline" disabled={blocked} onClick={reset}>{t("choose")}</Button></div>}
    </> : <>
      <fieldset disabled={blocked || !!preview} className="deal-resolution-choices">
        <legend className="deal-caption">{t("select")}</legend>
        {targets.map(({ finding, source, clause, topic, wording, term }) => {
          const checked = selected.includes(finding)
          return <label key={finding}>
            <input type="checkbox" data-deal-target-id={finding} checked={checked} disabled={!checked && selected.length >= 8}
              onChange={() => {
                setAnswer(undefined)
                setSelected(checked ? selected.filter(id => id !== finding) : [...selected, finding])
              }} />
            <span>
              <strong>{deal(`topic.${topic}`)} · {t("clause", { number: clause })}</strong>
              <bdi>{wording}</bdi>
            </span>
            <span>
              <strong>{deal("reference", { number: source })} · <bdi>{sources[source - 1].label}</bdi></strong>
              <bdi>{term}</bdi>
            </span>
          </label>
        })}
      </fieldset>
      {preview ? <>
        <Disclosure preview={preview} />
        <div className="deal-row">
          <Button type="button" data-deal-plan-confirm="" disabled={blocked} onClick={() => void prepare(preview.approval)}>
            <Sparkles data-icon="inline-start" aria-hidden="true" />{t("confirm")}
          </Button>
          <Button type="button" data-deal-plan-cancel="" disabled={blocked} variant="ghost" onClick={reset}>{deal("cancel")}</Button>
        </div>
      </> : <>
        {answer && <p role="alert" ref={error} tabIndex={-1} data-deal-resolution-error={answer.status}>
          {["denied", "invalid", "expired"].includes(answer.status) ? t(`plan.${answer.status}`)
            : ["withheld", "empty", "size"].includes(answer.status) ? deal(`errors.${answer.status}`)
              : semantic(`errors.${answer.status}`)}
        </p>}
        <div className="deal-row">
          <Button type="button" data-deal-plan="" disabled={!selected.length || blocked} onClick={() => void prepare()}>
            {t("prepare")}
          </Button>
          <p className="deal-caption" role="status">{t("count", { count: selected.length, total: targets.length })}</p>
        </div>
      </>}
    </>}
  </section>
}
