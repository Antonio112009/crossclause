// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { ArrowLeft, ChevronRight, LoaderCircle, Pencil, Sparkles } from "lucide-react"
import { useFormatter, useLocale, useTranslations } from "next-intl"
import { playbookIntelligence } from "@/app/workspace/playbook-intelligence"
import type { Playbook, PlaybookInput } from "@/lib/agent-playbooks"
import type { PlanTarget } from "@/lib/chat-review-plan"
import type { ReasoningDepth } from "@/lib/model-chat"
import type { IntelligenceRequest, IntelligenceResult } from "@/lib/playbook-intelligence"
import { Button } from "./ui/button"
import type { ConfirmedDraft } from "@/lib/draft-save"
import { Citations, PlaybookFindings } from "./playbook-findings"
import { PlaybookRepair } from "./playbook-repair"
import { ExactRequest } from "./plan-exact-request"

export type IntelligenceAccess = {
  target: PlanTarget
  actorId: string
  revision: number
  route: string
  depth: ReasoningDepth
  saved: boolean
  onRevision: (next: ConfirmedDraft) => void
  canRepair: boolean
  setRepairing: (active: boolean) => void
  browse: (number: string, trigger: HTMLButtonElement) => void
}
type Shortlist = Extract<IntelligenceResult, { status: "recommended" }>
export type IntelligenceTask = { action: "draft"; initial: string } |
  { action: "recommend"; items: Playbook[]; saved?: Shortlist } | { action: "assess"; item: Playbook; saved?: Extract<IntelligenceResult, { status: "assessed" }> }

const reference = ({ id, version }: Playbook) => ({ id, version })
const failures = {
  denied: "denied", withheld: "denied", size: "size", budget: "budget", retention: "retention",
  uncertain: "uncertain", expired: "expired", unavailable: "unavailable",
} as const

export function PlaybookIntelligence({ access, task, close, edit, inspect }: {
  access: IntelligenceAccess
  task: IntelligenceTask
  close: () => void
  edit?: (input: PlaybookInput) => void
  inspect?: (item: Playbook, shortlist: Shortlist) => void
}) {
  const t = useTranslations("playbooks.ai")
  const pb = useTranslations("playbooks")
  const plan = useTranslations("reviewPlan")
  const attack = useTranslations("contractAttack")
  const locale = useLocale() === "ru" ? "ru" : "en-GB"
  const fmt = useFormatter()
  const cost = (value: number) => fmt.number(value / 100, { currency: "GBP", style: "currency" })
  const [description, setDescription] = useState(task.action === "draft" ? task.initial : "")
  const shortlist = task.action === "draft" ? undefined : task.saved
  const [repair, setRepair] = useState<number[]>()
  const [exclude, setExclude] = useState<number[]>([])
  const [result, setResult] = useState<IntelligenceResult | undefined>(shortlist)
  const [busy, setBusy] = useState(false)
  const panel = useRef<HTMLDivElement>(null)
  const locked = useRef(false)
  const live = useRef(false)
  const { target, actorId, revision, depth, route, browse } = access
  const [request, setRequest] = useState<IntelligenceRequest | undefined>(() => {
    const settings = { revision, depth, route, locale } as const
    if (task.action === "recommend") return { ...settings, action: "recommend", candidates: task.items.map(reference) }
    if (task.action === "assess") return { ...settings, action: "assess", playbook: reference(task.item) }
  })

  // Only the free quotation is requested on entry. Dispatch always requires a click.
  useEffect(() => {
    live.current = true
    let cancelled = false
    if (request && !shortlist) {
      setBusy(true)
      playbookIntelligence(target, actorId, request).then(value => {
        if (!cancelled) setResult(value)
      }).catch(() => {
        if (!cancelled) setResult({ status: "unavailable" })
      }).finally(() => { if (!cancelled) setBusy(false) })
    }
    return () => { cancelled = true; live.current = false }
  }, [request, actorId, target.organisationId, target.projectId, target.contractId, shortlist])

  useLayoutEffect(() => {
    if (panel.current) panel.current.scrollTop = 0
    if (task.action === "draft" && !request) panel.current?.querySelector("textarea")?.focus()
    else panel.current?.focus({ preventScroll: true })
  }, [result, request, task.action, repair])

  async function approve() {
    if (busy || locked.current || !request || result?.status !== "preview") return
    locked.current = true
    setBusy(true)
    try {
      const response = await playbookIntelligence(target, actorId, request, result.approval)
      if (live.current) setResult(response.status === "preview" ? { status: "uncertain" } : response)
    } catch {
      if (live.current) setResult({ status: "uncertain" })
    } finally {
      locked.current = false
      if (live.current) setBusy(false)
    }
  }

  const outstanding = result?.status === "assessed" ? result.findings.filter(row => row.verdict !== "supported") : []
  const chosen = outstanding.map(row => row.criterion).filter(index => !exclude.includes(index))
  if (repair && task.action === "assess" && result?.status === "assessed" && request?.action === "assess") {
    return <PlaybookRepair access={access} item={task.item} request={request} selected={repair} before={result.findings}
      close={decided => {
        setRepair(undefined)
        access.setRepairing(false)
        if (decided) close()
      }} />
  }
  const preview = result?.status === "preview" ? result : undefined
  const charged = result && "pence" in result ? result.pence : undefined
  const criteria = task.action === "assess" ? task.item.criteria ?? [task.item.goal] : []
  const error = result && !["preview", "drafted", "recommended", "assessed"].includes(result.status)
    ? Object.hasOwn(failures, result.status) ? plan(failures[result.status as keyof typeof failures]) : t(result.status)
    : null
  function back() {
    if (task.action === "draft" && request && result?.status !== "drafted") {
      setRequest(undefined)
      setResult(undefined)
    } else close()
  }
  return <section className="review-plan pb-library pi-panel" data-pi-panel={task.action} aria-label={t(task.action)} aria-busy={busy}>
    <header>
      <Button size="icon-sm" type="button" variant="ghost" aria-label={pb("back")} disabled={busy} onClick={back}><ArrowLeft /></Button>
      <h3>{t(task.action)}</h3>
      {busy && <LoaderCircle size={16} className="motion-safe:animate-spin" aria-hidden="true" />}
    </header>
    <div ref={panel} tabIndex={-1} className="plan-body">
      {!request && <label className="plan-goal-label">
        <strong>{t("description")}</strong>
        <textarea rows={7} data-pi-description="" placeholder={t("example")} maxLength={6000} value={description}
          onChange={event => setDescription(event.target.value)} />
        <small>{t("draftHelp")}</small>
      </label>}
      {task.action === "assess" && <div className="pb-summary">
        <strong>{pb("active", { name: task.item.name, version: task.item.version })}</strong>
        <small>{plan("rev", { revision })} · {t("checkCount", { count: criteria.length })}</small>
      </div>}
      {busy && <p role="status">{t(preview ? "running" : "pricing")}</p>}
      {error && <p role="alert" data-pi-error="">{error}</p>}
      {charged !== undefined && <small role="status" data-pi-charge="" data-pence={charged}>{t("charged", { cost: cost(charged) })}</small>}
      {preview && <>
        <div className="plan-history">
          <p>{t(task.action + "Help")}</p>
          {task.action === "draft" && <p className="plan-goal" dir="auto">{description}</p>}
          {task.action === "recommend" && <>
            <strong>{t("included", { count: task.items.length })} · {plan("rev", { revision })}</strong>
            <ol>{task.items.map(item => <li key={item.id}>{pb("active", { name: item.name, version: item.version })}</li>)}</ol>
          </>}
          {task.action === "assess" && <ol>{criteria.map((value, i) => <li key={i} dir="auto">{value}</li>)}</ol>}
        </div>
        <ExactRequest call={preview} />
      </>}
      {result?.status === "drafted" && <article className="pb-detail" data-pi-prepared="">
        <div className="plan-history">
          <small>{t("unsaved")}</small>
          <h4 dir="auto">{result.input.name}</h4>
          <p dir="auto">{result.input.goal}</p>
          <small>{[attack(result.input.role), result.input.contractType].filter(Boolean).join(" · ")}</small>
        </div>
        <strong>{t("criteria")}</strong>
        <ol>{result.input.criteria?.map((text, i) => <li key={i} dir="auto">{text}</li>)}</ol>
        <strong>{plan("steps")}</strong>
        <ol>{result.input.steps.map(step => <li key={step}>{plan("kind." + step)}</li>)}</ol>
        <small>{pb("pauseLabel")} · {pb("pause." + result.input.pause)}</small>
      </article>}
      {result?.status === "recommended" && task.action === "recommend" && <>
        <p role="status">{t(result.matches.length ? "suggested" : "noMatches")}</p>
        {result.matches.map(match => {
          const item = task.items[match.candidate - 1]
          return <article className="pi-finding" key={item.id}>
            <Button type="button" size="sm" variant="outline" data-pi-match="" onClick={() => inspect?.(item, result)}>
              {item.name}<ChevronRight data-icon="inline-end" />
            </Button>
            <p dir="auto">{match.reason}</p>
            <Citations evidence={match.evidence} browse={browse} />
          </article>
        })}
      </>}
      {result?.status === "assessed" && <PlaybookFindings findings={result.findings} criteria={criteria} browse={browse}
        selection={access.canRepair ? { chosen, toggle: index => setExclude(previous =>
          previous.includes(index) ? previous.filter(i => i !== index) : [...previous, index]) } : undefined} />}
    </div>
    <footer>
      {outstanding.length > 0 && (access.canRepair ?
        <Button size="sm" type="button" disabled={!chosen.length || !access.saved} data-pe-repair=""
          onClick={() => { access.setRepairing(true); setRepair(chosen) }}>
          <Pencil data-icon="inline-start" />{pb("repair.open", { count: chosen.length })}
        </Button> : <small>{pb("repair.permission")}</small>)}
      {!request ? <Button type="button" size="sm" data-pi-preview="" disabled={!description.trim()} onClick={() =>
        setRequest({ action: "draft", revision, route, depth, locale, description: description.trim() })}>
        {t("preview")}
      </Button> : preview ? <>
        <div className="plan-total"><span>{t("maximum")}</span><strong data-pi-price="" data-pence={preview.maxPence}>{cost(preview.maxPence)}</strong></div>
        <Button type="button" size="sm" data-pi-approve="" disabled={busy} onClick={approve}>
          <Sparkles data-icon="inline-start" />{t("approve." + task.action)}
        </Button>
      </> : result?.status === "drafted" ?
        <Button type="button" size="sm" data-pi-edit="" onClick={() => edit?.(result.input)}>
          <Pencil data-icon="inline-start" />{t("edit")}
        </Button> :
        <Button size="sm" type="button" variant="outline" disabled={busy} onClick={back}>{pb("back")}</Button>}
    </footer>
  </section>
}
