// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useId, useLayoutEffect, useRef, useState } from "react"
import { useLocale, useTranslations } from "next-intl"
import { ArrowUpRight, ChevronDown, Sparkles } from "lucide-react"
import { ChangeSet, DecisionOutcome, RequestDetails } from "./semantic-changes"
import { Button } from "@/components/ui/button"
import { contractLink } from "@/lib/contract-links"
import { depthFor, modelFor, reasoningDepths, type ReasoningDepth } from "@/lib/model-chat"
import type { ScenarioRole } from "@/lib/scenarios"
import type { SemanticAccess, SemanticContext, SemanticDecision, SemanticDecisionResponse, SemanticFinding,
  SemanticReading, SemanticResponse, SemanticTarget } from "@/lib/semantic-scenario"

type Props = {
  access: SemanticAccess
  target: SemanticTarget
  role: ScenarioRole
  revision: number
  unsaved: boolean
  href: string
}

function Situation({ context }: { context: SemanticContext }) {
  const t = useTranslations("semanticReview")
  return <div className="semantic-situation">
    <strong dir="auto">{context.event}</strong>
    {context.condition && <p dir="auto">{context.condition}</p>}
    <p>{t(context.applicability === "yes" ? "applies" : "tentative")}</p>
  </div>
}

function Finding({ finding, revision, href, phase }: {
  finding: SemanticFinding
  revision: number
  href: string
  phase?: "before" | "after"
}) {
  const t = useTranslations("semanticReview")
  const library = useTranslations("scenarioLibrary")
  return <div className="semantic-stack" data-semantic-phase={phase} data-revision={revision}
    data-semantic-coverage={finding.coverage}>
    <strong className="semantic-verdict">
      {phase && <>{library(phase, { revision })} · </>}{t(`coverage.${finding.coverage}`)}
    </strong>
    <p dir="auto">{finding.explanation}</p>
    <p className="semantic-consequence"><strong>{t("risk")}</strong> <bdi>{finding.risk}</bdi></p>
    {finding.evidence.length ? <div>
      <strong>{t(finding.evidence.length > 1 ? "chain" : "evidence")}</strong>
      <ol className="semantic-citations">
        {finding.evidence.map(({ clause, label, quote, effect }) =>
          <li key={clause} data-semantic-evidence={clause}>
            <a target="_blank" rel="noopener noreferrer" href={contractLink(href, { revision, clause })}
              aria-label={library("openClause", { label, revision })}>
              <bdi>{label}</bdi> <ArrowUpRight aria-hidden="true" />
            </a>
            <blockquote dir="auto">{quote}</blockquote>
            <p dir="auto">{effect}</p>
          </li>)}
      </ol>
    </div> : <p>{t("noEvidence")}</p>}
    <p><strong>{t("clarify")}</strong> <bdi>{finding.question}</bdi></p>
  </div>
}

function change(before: SemanticFinding["coverage"], after: SemanticFinding["coverage"]) {
  if (before === "unclear" || after === "unclear") return "unverified"
  if (after === "supported") return before === "supported" ? "steady" : "gain"
  if (before === "supported") return "new"
  return "remaining"
}

function Findings({ response, replay, role, href }: {
  response: SemanticReading
  replay?: SemanticReading
  role: ScenarioRole
  href: string
}) {
  const t = useTranslations("semanticReview")
  const library = useTranslations("scenarioLibrary")
  const { revision, result, context } = response
  return <div className="semantic-stack" data-semantic-result="" data-revision={revision}
    data-semantic-comparison={replay?.revision}>
    <Situation context={context} />
    {(replay ? [response, replay] : [response]).map(item => <div key={item.revision}>
      <p role="status">{t("reviewed", { role: library(role), revision: item.revision, model: item.model,
        cost: (item.pence / 100).toFixed(2) })}</p>
      <p className="semantic-summary" dir="auto">{item.result.summary}</p>
    </div>)}
    {result.findings.map(finding => {
      const next = replay?.result.findings.find(item => item.criterion === finding.criterion)
      const signal = next && change(finding.coverage, next.coverage)
      return <section className="semantic-stack semantic-finding" key={finding.criterion} data-semantic-change={signal}>
        <div>
          <h5 dir="auto">{context.safeguards[finding.criterion - 1]}</h5>
          {signal && <strong className="semantic-verdict">{context.applicability === "unknown"
            ? library("conditional", { finding: t(`change.${signal}`) }) : t(`change.${signal}`)}</strong>}
        </div>
        <div className="semantic-pair">
          <Finding href={href} finding={finding} revision={revision} phase={next && "before"} />
          {replay && next && <Finding href={href} finding={next} revision={replay.revision} phase="after" />}
        </div>
      </section>
    })}
    <p>{t("limits")}</p>
  </div>
}

type Reviewed = { reading: SemanticReading; role: ScenarioRole; strengthen: boolean }
type SessionProps = Props & { locale: "en-GB" | "ru" }

function ReviewForm({ access, target, role: initialRole, revision, locale, complete }: SessionProps & {
  complete: (value: Reviewed) => void
}) {
  const t = useTranslations("semanticReview")
  const library = useTranslations("scenarioLibrary")
  const generator = useTranslations("companyExperience.generator")
  const { models, review } = access
  const preset = modelFor("review", models.routes)
  const choices = models.models.filter(item => item.id === preset || models.routes?.choices?.includes(item.id))
  const [role, setRole] = useState(initialRole)
  const [route, setRoute] = useState(preset)
  const [depth, setDepth] = useState<ReasoningDepth>(() => depthFor("review", models.routes))
  const [strengthen, setStrengthen] = useState(false)
  const [response, setResponse] = useState<Exclude<SemanticResponse, SemanticReading>>()
  const form = useRef<HTMLFieldSetElement>(null)
  const [pending, setPending] = useState<"preparing" | "sending">()
  const lock = useRef(false)
  const choice = choices.find(item => item.id === route)
  const reasoning = choice?.reasoning ? depth : "auto"

  async function request(approval?: string) {
    if (!choice || lock.current) return
    lock.current = true
    setPending(approval ? "sending" : "preparing")
    setResponse(undefined)
    try {
      const result = await review({ target, role, revision, locale, route, depth: reasoning, ...(strengthen && { strengthen: true }) }, approval)
      if (result.status !== "reviewed") setResponse(result)
      else if (result.revision !== revision) setResponse({ status: "withheld" })
      else if (form.current) complete({ reading: result, role, strengthen })
    } catch {
      setResponse({ status: approval ? "uncertain" : "unavailable" })
    } finally {
      setPending(undefined)
      lock.current = false
    }
  }

  return <>
    <p>{t("scope", { revision, role: library(role) })}</p>
    <fieldset ref={form} className="semantic-settings" disabled={!!pending} onChange={() => setResponse(undefined)}>
      {target.kind === "company" && <label>{t("side")}
        <select data-semantic-role="" value={role} onChange={event => setRole(event.target.value as ScenarioRole)}>
          <option value="supplier">{library("supplier")}</option>
          <option value="client">{library("client")}</option>
        </select>
      </label>}
      <label>{generator("model")}
        <select data-semantic-model="" value={route} onChange={event => setRoute(event.target.value)}>
          {!choice && <option value={route} disabled>{generator("choose")}</option>}
          {choices.map(item => <option key={item.id} value={item.id}>{item.provider} · {item.model}</option>)}
        </select>
      </label>
      {choice?.reasoning && <label>{generator("depth")}
        <select data-semantic-depth="" value={depth} onChange={event => setDepth(event.target.value as ReasoningDepth)}>
          {reasoningDepths.map(value => <option value={value} key={value}>{generator(`levels.${value}`)}</option>)}
        </select>
      </label>}
      {access.decide && <label className="semantic-strengthen">
        <input type="checkbox" data-semantic-strengthen="" checked={strengthen}
          onChange={event => setStrengthen(event.target.checked)} />
        <span>{t("strengthen")}</span>
      </label>}
    </fieldset>
    {pending && <p role="status">{t(pending)}</p>}
    {response?.status === "preview" ? <div data-semantic-request="" className="semantic-stack semantic-request">
      <Situation context={response.context} />
      <div>
        <strong>{library("expected")}</strong>
        <ul>{response.context.safeguards.map((text, index) => <li key={index} dir="auto">{text}</li>)}</ul>
      </div>
      <RequestDetails preview={response} />
      <p>{t(strengthen ? "draftDisclosure" : "disclosure")}</p>
      <Button type="button" data-semantic-confirm="" onClick={() => void request(response.approval)}>
        <Sparkles data-icon="inline-start" aria-hidden="true" />{t("confirm")}
      </Button>
    </div> : <>
      {response && <p role="alert" data-semantic-error={response.status}>{t(`errors.${response.status}`)}</p>}
      {!pending && <Button type="button" variant="outline" data-semantic-preview="" disabled={!choice}
        onClick={() => void request()}>{generator("preview")}</Button>}
    </>}
  </>
}

// Key only the request form by revision. A live update may arrive while
// accepting the changes, before the server returns its recheck and receipt.
function ReviewSession(props: SessionProps) {
  const t = useTranslations("semanticReview")
  const { revision, unsaved, href, access } = props
  const [reviewed, setReviewed] = useState<Reviewed>()
  const [decision, setDecision] = useState<SemanticDecisionResponse>()
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const outcome = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (decision) outcome.current?.focus()
  }, [decision])

  if (!reviewed) return unsaved ? <p role="status">{t("unsaved")}</p>
    : <ReviewForm key={revision} {...props} complete={setReviewed} />

  const { reading, role, strengthen } = reviewed
  const saved = decision?.status === "saved" ? decision : undefined
  const replay = saved?.replay?.status === "reviewed" ? saved.replay : undefined
  const stale = saved?.revision ? revision > saved.revision : revision !== reading.revision

  async function submit(request: SemanticDecision) {
    if (lock.current || !access.decide || unsaved || revision !== reading.revision || decision) return
    lock.current = true
    setBusy(true)
    const outcome = await access.decide(request).catch(() => ({ status: "unavailable" as const }))
    setDecision(outcome)
    setBusy(false)
    if (outcome.status === "saved" && outcome.update) access.onRevision(outcome.update)
  }

  return <>
    {decision && <div ref={outcome} tabIndex={-1}>
      <DecisionOutcome decision={decision} before={reading.revision} company={props.target.kind === "company"} />
    </div>}
    {!busy && (unsaved || stale) && <p role="alert">{t(unsaved ? "unsaved" : "later", { revision })}</p>}
    <Findings response={reading} replay={replay} role={role} href={href} />
    {strengthen && !reading.proposal && <p data-semantic-no-edits="">{t("noEdits")}</p>}
    {busy ? <p role="status">{t("saving")}</p>
      : !decision && !unsaved && !stale && reading.proposal && access.decide &&
        <ChangeSet proposal={reading.proposal} revision={reading.revision} role={role} href={href}
          submit={request => void submit(request)} />}
    <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => {
      lock.current = false
      setDecision(undefined)
      setReviewed(undefined)
    }}>{t("reset")}</Button>
  </>
}

export function SemanticReview(props: Props) {
  const locale = useLocale() === "ru" ? "ru" : "en-GB"
  const t = useTranslations("semanticReview")
  const [open, setOpen] = useState(false)
  const panel = useId()
  const { href, target, role, access } = props
  const key = JSON.stringify([href, target, role, locale, access.models, !!access.decide])
  return <div className="semantic-review" data-semantic-review={target.id}>
    <Button type="button" variant="outline" size="sm" data-semantic-toggle="" aria-expanded={open} aria-controls={panel}
      onClick={() => setOpen(!open)}>
      <Sparkles data-icon="inline-start" aria-hidden="true" />{t("title")}
      <ChevronDown data-icon="inline-end" aria-hidden="true" />
    </Button>
    <div id={panel} className="semantic-stack semantic-panel" hidden={!open}>
      {open && <ReviewSession key={key} {...props} locale={locale} />}
    </div>
  </div>
}
