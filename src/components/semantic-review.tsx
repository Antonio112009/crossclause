// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useId, useRef, useState } from "react"
import { useLocale, useTranslations } from "next-intl"
import { ArrowUpRight, ChevronDown, Sparkles } from "lucide-react"
import { Button } from "@/components/ui/button"
import { contractLink } from "@/lib/contract-links"
import { depthFor, modelFor, reasoningDepths, type ReasoningDepth } from "@/lib/model-chat"
import type { ScenarioRole } from "@/lib/scenarios"
import type { SemanticAccess, SemanticContext, SemanticResponse, SemanticTarget } from "@/lib/semantic-scenario"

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

function Findings({ response, role, href }: {
  response: Extract<SemanticResponse, { status: "reviewed" }>
  role: ScenarioRole
  href: string
}) {
  const t = useTranslations("semanticReview")
  const library = useTranslations("scenarioLibrary")
  const { revision, result, context, model, pence } = response
  return <div className="semantic-stack" data-semantic-result="" data-revision={revision}>
    <p role="status">{t("reviewed", { role: library(role), revision, model, cost: (pence / 100).toFixed(2) })}</p>
    <Situation context={context} />
    <p className="semantic-summary" dir="auto">{result.summary}</p>
    {result.findings.map(finding =>
      <section className="semantic-stack semantic-finding" key={finding.criterion} data-semantic-coverage={finding.coverage}>
        <div>
          <strong className="semantic-verdict">{t(`coverage.${finding.coverage}`)}</strong>
          <h5 dir="auto">{context.safeguards[finding.criterion - 1]}</h5>
        </div>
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
      </section>)}
    <p>{t("limits")}</p>
  </div>
}

function ReviewForm({ access, target, role: initialRole, revision, href, locale }: Props & { locale: "en-GB" | "ru" }) {
  const t = useTranslations("semanticReview")
  const library = useTranslations("scenarioLibrary")
  const generator = useTranslations("companyExperience.generator")
  const { models, review } = access
  const preset = modelFor("review", models.routes)
  const choices = models.models.filter(item => item.id === preset || models.routes?.choices?.includes(item.id))
  const [role, setRole] = useState(initialRole)
  const [route, setRoute] = useState(preset)
  const [depth, setDepth] = useState<ReasoningDepth>(() => depthFor("review", models.routes))
  const [response, setResponse] = useState<SemanticResponse>()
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
      const result = await review({ target, role, revision, locale, route, depth: reasoning }, approval)
      setResponse(result.status === "reviewed" && result.revision !== revision ? { status: "withheld" } : result)
    } catch {
      setResponse({ status: approval ? "uncertain" : "unavailable" })
    } finally {
      setPending(undefined)
      lock.current = false
    }
  }

  if (response?.status === "reviewed") return <>
    <Findings response={response} role={role} href={href} />
    <Button type="button" variant="outline" size="sm" onClick={() => setResponse(undefined)}>{t("reset")}</Button>
  </>

  return <>
    <p>{t("scope", { revision, role: library(role) })}</p>
    <fieldset className="semantic-settings" disabled={!!pending} onChange={() => setResponse(undefined)}>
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
    </fieldset>
    {pending && <p role="status">{t(pending)}</p>}
    {response?.status === "preview" ? <div data-semantic-request="" className="semantic-stack semantic-request">
      <Situation context={response.context} />
      <div>
        <strong>{library("expected")}</strong>
        <ul>{response.context.safeguards.map((text, index) => <li key={index} dir="auto">{text}</li>)}</ul>
      </div>
      <div>
        <strong>{response.provider} · {response.model} · {generator(`levels.${response.depth}`)}</strong>
        <p>{response.origin}</p>
        <p>{generator("terms", { bytes: response.bytes, days: response.retentionDays, cost: (response.maxPence / 100).toFixed(2) })}</p>
      </div>
      <details>
        <summary>{t("payload", { count: response.clauseCount })}</summary>
        <pre tabIndex={0}>{response.instructions}</pre>
        <pre tabIndex={0}>{response.input}</pre>
      </details>
      <p>{t("disclosure")}</p>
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

export function SemanticReview(props: Props) {
  const locale = useLocale() === "ru" ? "ru" : "en-GB"
  const t = useTranslations("semanticReview")
  const [open, setOpen] = useState(false)
  const panel = useId()
  const { href, revision, target, role, unsaved, access } = props
  // Remount on any change of scope so an earlier paid response cannot replace a new request.
  const key = JSON.stringify([href, revision, target, role, locale, access.models])
  return <div className="semantic-review" data-semantic-review={target.id}>
    <Button type="button" variant="outline" size="sm" data-semantic-toggle="" aria-expanded={open} aria-controls={panel}
      onClick={() => setOpen(!open)}>
      <Sparkles data-icon="inline-start" aria-hidden="true" />{t("title")}
      <ChevronDown data-icon="inline-end" aria-hidden="true" />
    </Button>
    <div id={panel} className="semantic-stack semantic-panel" hidden={!open}>
      {open && (unsaved ? <p role="status">{t("unsaved")}</p> : <ReviewForm key={key} {...props} locale={locale} />)}
    </div>
  </div>
}
