// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { useFormatter, useTranslations } from "next-intl"
import { ArrowLeft, LoaderCircle, Pencil } from "lucide-react"
import { decidePlaybookRepair, playbookRepair } from "@/app/workspace/playbook-repair"
import type { DashboardBook } from "@/lib/playbook-dashboard"
import type { AssessRequest, RepairDecisionResult, RepairProposal, RepairRequest, RepairResult } from "@/lib/playbook-enforcement"
import type { Assessment } from "@/lib/playbook-intelligence"
import type { IntelligenceAccess } from "./playbook-intelligence"
import { PlaybookFindings } from "./playbook-findings"
import { ExactRequest } from "./plan-exact-request"
import { Button } from "./ui/button"

export function PlaybookRepair({ access, item, request, selected, before, close, existing }: {
  access: Pick<IntelligenceAccess, "target" | "actorId" | "saved" | "revision"> &
    Partial<Pick<IntelligenceAccess, "onRevision" | "browse">>
  item: DashboardBook
  existing?: RepairProposal
  request: AssessRequest
  selected: number[]
  before: Assessment[]
  close: (decided: boolean) => void
}) {
  const t = useTranslations("playbooks.repair")
  const ai = useTranslations("playbooks.ai")
  const pb = useTranslations("playbooks")
  const plan = useTranslations("reviewPlan")
  const fmt = useFormatter()
  const cost = (value: number) => fmt.number(value / 100, { currency: "GBP", style: "currency" })
  const [input] = useState<RepairRequest>(() => {
    const { action: _, ...settings } = request
    return { ...settings, criteria: selected }
  })
  const { target, actorId } = access
  const [result, setResult] = useState<RepairResult | undefined>(existing)
  const [decision, setDecision] = useState<RepairDecisionResult>()
  const [replay, setReplay] = useState(false)
  const [expired, setExpired] = useState(false)
  const [reason, setReason] = useState("")
  const [reject, setReject] = useState(false)
  const [busy, setBusy] = useState(false)
  const locked = useRef(false)
  const panel = useRef<HTMLDivElement>(null)
  const disclosure = useRef<HTMLDivElement>(null)
  const current = access.saved && access.revision === request.revision
  const criteria = item.criteria ?? [item.goal]
  const preview = result?.status === "preview" ? result : undefined
  const proposal = result?.status === "proposed" ? result : undefined
  const saved = decision?.status === "saved" ? decision : undefined
  const checked = saved?.replay

  useEffect(() => {
    if (existing) return
    let cancelled = false
    playbookRepair(target, actorId, input).then(response => {
      if (!cancelled) setResult(response)
    }).catch(() => { if (!cancelled) setResult({ status: "unavailable" }) })
    return () => { cancelled = true }
  }, [target.organisationId, target.projectId, target.contractId, actorId, input, existing])
  const deadline = proposal?.replay?.expires
  useEffect(() => {
    if (!deadline) return
    const timer = setTimeout(() => setExpired(true), Math.max(0, deadline - Date.now()))
    return () => clearTimeout(timer)
  }, [deadline])

  useLayoutEffect(() => {
    if (panel.current) panel.current.scrollTop = 0
    panel.current?.focus({ preventScroll: true })
  }, [result, decision])

  async function approve() {
    if (locked.current || !preview || !current) return
    locked.current = true
    setBusy(true)
    try {
      const outcome = await playbookRepair(target, actorId, input, preview.approval)
      setResult(outcome.status === "preview" ? { status: "uncertain" } : outcome)
    } catch { setResult({ status: "uncertain" }) }
    finally { locked.current = false; setBusy(false) }
  }
  async function decide() {
    if (locked.current || !current || !proposal?.ticket || decision || (reject && !reason.trim())) return
    if (!reject && replay && deadline && Date.now() >= deadline) return setExpired(true)
    locked.current = true
    setBusy(true)
    const { ticket } = proposal
    const outcome = await decidePlaybookRepair(target, actorId, reject ? { action: "reject", ticket, reason: reason.trim() } :
      replay && proposal.replay ? { action: "accept", ticket, replayApproval: proposal.replay.approval } :
        { action: "accept", ticket }).catch(() => ({ status: "uncertain" as const }))
    setDecision(outcome)
    setBusy(false)
    locked.current = false
    if (outcome.status === "saved" && outcome.update) access.onRevision?.(outcome.update)
  }
  function failure(status: string) {
    if (["budget", "size", "retention", "expired", "denied", "unavailable", "uncertain"].includes(status)) return plan(status)
    if (["changed", "duplicate", "empty", "invalidAnswer", "invalid"].includes(status)) return ai(status)
    return t("stale")
  }
  const leave = () => close(!!decision || !current)
  return <section className="review-plan pb-library pi-panel" aria-label={t("title")} aria-busy={busy}>
    <header>
      <Button type="button" variant="ghost" size="icon-sm" aria-label={pb("back")} disabled={busy} onClick={leave}><ArrowLeft /></Button>
      <h3>{t("title")}</h3>
      {busy && <LoaderCircle size={16} className="motion-safe:animate-spin" aria-hidden="true" />}
    </header>
    <div className="plan-body" tabIndex={-1} ref={panel}>
      <div className="pb-summary">
        <strong>{pb("active", { name: item.name, version: item.version })}</strong>
        <small>{plan("rev", { revision: saved?.revision ?? request.revision })}</small>
      </div>
      {!result && <p role="status">{ai("pricing")}</p>}
      {busy && <p role="status">{preview ? ai("running") : t("saving")}</p>}
      {!current && !decision && !busy && <p role="alert">{t("stale")}</p>}
      {decision && !saved && <p role="alert">{["uncertain", "unavailable"].includes(decision.status) ?
        t("verify") : failure(decision.status)}</p>}
      {saved && <>
        <strong role="status" className="pb-success" data-pe-saved="">
          {saved.revision ? t("saved", { revision: saved.revision }) : t("rejected")}
        </strong>
        {saved.revision && !saved.update && <p role="alert">{t("refresh")}</p>}
        {checked ? <>
          {"pence" in checked && checked.pence !== undefined && <small>{t("recheckCost", { cost: cost(checked.pence) })}</small>}
          {checked.status === "assessed" ? <PlaybookFindings findings={checked.findings} before={before} criteria={criteria}
            browse={access.saved && access.revision === saved.revision ? access.browse : undefined} /> :
            <p role="alert">{t("unchecked")} {failure(checked.status)}</p>}
        </> : saved.revision && <p>{t("deferred")}</p>}
      </>}
      {result && !preview && !proposal && <p role="alert">{failure(result.status)}</p>}
      {preview && <>
        <p>{t("scope")}</p>
        <ol>{selected.map(index => <li value={index} key={index} dir="auto">{criteria[index - 1]}</li>)}</ol>
        <ExactRequest call={preview} />
      </>}
      {result && "pence" in result && result.pence !== undefined && <small>{t("cost", { cost: cost(result.pence) })}</small>}
      {proposal && !decision && <>
        <div className="plan-history">
          <small>{proposal.model}</small>
          <p dir="auto">{proposal.summary}</p>
        </div>
        {!proposal.edits.length && <p>{t("empty")}</p>}
        {proposal.edits.map(edit => <article className="pi-finding" data-pe-edit="" key={edit.id}>
          <strong dir="auto">{edit.label}</strong>
          {edit.criteria.map(index => <small key={index} dir="auto">{ai("criterion", { number: index })} · {criteria[index - 1]}</small>)}
          <div className="pe-before"><strong>{t("before")}</strong><p dir="auto">{edit.original}</p></div>
          <div className="pe-after"><strong>{t("after")}</strong><p dir="auto">{edit.replacement}</p></div>
          <div><strong>{t("reason")}</strong><p dir="auto">{edit.reason}</p></div>
          <div><strong>{t("effect")}</strong><p dir="auto">{edit.expectedEffect}</p></div>
        </article>)}
        {proposal.ticket && <>
          <p className="plan-history">{t("shared")}</p>
          {reject ? <label className="plan-goal-label">{t("why")}
            <textarea autoFocus rows={3} maxLength={2000} disabled={busy} value={reason}
              onChange={event => setReason(event.target.value)} />
          </label> : <>
            {proposal.replay ? <div ref={disclosure} className="pb-summary">
              <strong>{t("optional")}</strong>
              {expired ? <p role="alert">{t("expired")}</p> :
                <small>{t("until", { time: fmt.dateTime(new Date(proposal.replay.expires), { timeStyle: "medium" }) })}</small>}
              <ExactRequest call={proposal.replay} />
            </div> : <small>{t("noQuote")}</small>}
            <small>{t("automatic")}</small>
          </>}
        </>}
      </>}
    </div>
    <footer>
      {preview && <div className="plan-total">
        <span>{ai("maximum")}</span>
        <strong data-pe-price="" data-pence={preview.maxPence}>{cost(preview.maxPence)}</strong>
      </div>}
      {preview ? <Button type="button" size="sm" data-pe-approve="" disabled={busy || !current} onClick={approve}>
        <Pencil data-icon="inline-start" />{t("approve")}
      </Button> : proposal?.ticket && !decision ? <>
        <small>{t("decision", { edits: proposal.edits.length, clauses: new Set(proposal.edits.map(edit => edit.clause)).size })}</small>
        {!reject && proposal.replay && <label className="plan-pause">
          <input type="checkbox" data-pe-replay="" checked={replay} disabled={busy || !current || (expired && !replay)}
            onChange={event => {
              setReplay(event.target.checked)
              if (event.target.checked) disclosure.current?.scrollIntoView({ block: "nearest" })
            }} />
          <span data-pe-price="" data-pence={proposal.replay.maxPence}>
            {expired ? t("quoteEnded") : t("recheck", { cost: cost(proposal.replay.maxPence) })}
          </span>
        </label>}
        <div className="plan-actions pe-actions">
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => setReject(!reject)}>
            {t(reject ? "cancel" : "reject")}
          </Button>
          <Button type="button" size="sm" data-pe-accept={reject ? undefined : ""} onClick={decide}
            disabled={busy || !current || (reject ? !reason.trim() : replay && expired)} variant={reject ? "destructive" : "default"}>
            {t(reject ? "confirmReject" : replay ? "acceptRecheck" : "accept")}
          </Button>
        </div>
      </> : <Button type="button" size="sm" variant="outline" disabled={busy} onClick={leave}>{pb("back")}</Button>}
    </footer>
  </section>
}
