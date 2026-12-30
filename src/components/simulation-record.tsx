// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useFormatter, useTranslations } from "next-intl"
import { ArrowUpRight, LockKeyhole, RotateCcw } from "lucide-react"
import { Button } from "@/components/ui/button"
import { contractLink } from "@/lib/contract-links"
import { committedPence, sides, simulationStep, type Assessment, type Charge, type Citation, type Simulation,
  type SimulationResult, type SimulationRole } from "@/lib/simulation"

export type SimulationPreview = Extract<SimulationResult, { status: "preview" }>

function usePounds() {
  const format = useFormatter()
  return (pence: number) => format.number(pence / 100, { style: "currency", currency: "GBP" })
}

function Citations({ citations, href }: { citations: Citation[]; href: string }) {
  const t = useTranslations("agreementReview")
  return citations.map((item, index) => <div key={index} data-citation={item.clause} className="simulation-citation">
    <a href={contractLink(href, { revision: item.revision, clause: item.clause })} target="_blank" rel="noopener noreferrer">
      <bdi>{item.label}</bdi> · {t("revision", { revision: item.revision })} <ArrowUpRight className="inline size-3.5" aria-hidden="true" />
    </a>
    <blockquote className="whitespace-pre-wrap" dir="auto">{item.quote}</blockquote>
  </div>)
}

function Costs({ charges }: { charges: Charge[] }) {
  const t = useTranslations("simulation")
  const model = useTranslations("modelChat")
  const pounds = usePounds()
  if (!charges.length) return null
  return <div className="simulation-costs">
    {charges.map(item => <div key={item.id} data-charge={item.role} data-status={item.status}>
      <span>{t(item.role)} · <bdi>{item.provider} · {item.model}</bdi> · {model(item.depth)}</span>
      <span>{t(`charge.${item.status}`)} · {item.pence === undefined ? t("held") : pounds(item.pence)} · {t("maximum", { cost: pounds(item.maxPence) })}</span>
    </div>)}
  </div>
}

export function CaseSummary({ run, revision, busy, reuse }: {
  run: Simulation
  revision: number
  busy: boolean
  reuse: () => void
}) {
  const t = useTranslations("simulation")
  const pounds = usePounds()
  const step = simulationStep(run)
  const paid = run.charges.reduce((sum, item) => sum + (item.pence ?? 0), 0)
  return <section className="simulation-summary">
    <div className="simulation-heading">
      <span className="simulation-revision"><LockKeyhole aria-hidden="true" />{t("pinned", { revision: run.revision })}</span>
      <Button size="sm" type="button" variant="outline" disabled={busy} onClick={reuse}>
        <RotateCcw data-icon="inline-start" aria-hidden="true" />{t("reuse")}
      </Button>
    </div>
    <h3 className="whitespace-pre-wrap" dir="auto">{run.setup.issue}</h3>
    <p className="simulation-note">
      {t("progress", { done: step.assessment ? step.round : step.round - 1, total: run.setup.rounds })}
      {" · "}{t("spent", { cost: pounds(paid) })}
      {committedPence(run) > paid && " · " + t("reserved", { cost: pounds(committedPence(run) - paid) })}
    </p>
    {run.revision !== revision && <p className="simulation-note">{t("older", { revision })}</p>}
    <details>
      <summary>{t("caseDetails")}</summary>
      <dl className="simulation-facts">
        {sides.map(side => <div key={side}><dt>{t(side)}</dt>
          <dd><bdi>{run.setup[side]}</bdi>{run.setup.human === side && " · " + t("humanFree")}</dd></div>)}
        {run.focusLabel && <div><dt>{t("focusLabel")}</dt><dd>{run.focusLabel}</dd></div>}
        {(["facts", "assumptions", "evidence"] as const).map(item => <div key={item}>
          <dt>{t(item)}</dt><dd dir="auto">{run.setup[item] || t("none")}</dd>
        </div>)}
      </dl>
    </details>
  </section>
}

export function Transcript({ run, href }: { run: Simulation; href: string }) {
  const t = useTranslations("simulation")
  const judgement = run.charges.filter(item => item.role === "arbiter")
  return <>
    {Array.from({ length: run.setup.rounds }, (_, index) => {
      const round = index + 1
      const statements = run.statements.filter(item => item.round === round)
      const charges = run.charges.filter(item => item.round === round && item.role !== "arbiter")
      if (!statements.length && !charges.length) return null
      return <section key={round} data-round={round} className="simulation-round">
        <h4>{t("round", { round })}</h4>
        {statements.length > 0 && <div className="simulation-pair">
          {sides.map(side => {
            const item = statements.find(entry => entry.side === side)
            return item && <article key={side} data-statement={side}>
              <h5>{t(side)} · <bdi>{run.setup[side]}</bdi></h5>
              <p className="simulation-note">{item.model ?? t("humanFree")}</p>
              <p data-argument className="whitespace-pre-wrap" dir="auto">{item.argument}</p>
              <Citations href={href} citations={item.citations} />
            </article>
          })}
        </div>}
        <Costs charges={charges} />
      </section>
    })}
    {run.assessment && <AssessmentRecord run={run} assessment={run.assessment} href={href} />}
    <Costs charges={judgement} />
  </>
}

function AssessmentRecord({ run, assessment, href }: { run: Simulation; assessment: Assessment; href: string }) {
  const t = useTranslations("simulation")
  return <section data-assessment className="simulation-assessment">
    <div>
      <h4>{t("assessment")} · <bdi>{assessment.model}</bdi></h4>
      <p className="simulation-note">{t("assessmentLimits")}</p>
    </div>
    <p data-reasoning className="whitespace-pre-wrap" dir="auto">{assessment.reasoning}</p>
    <Citations href={href} citations={assessment.citations} />
    <div className="simulation-pair">
      {sides.map(side => <article data-position={side} key={side}>
        <h5>{t(side)} · <bdi>{run.setup[side]}</bdi></h5>
        <dl>
          {(["strength", "weakness", "concession"] as const).map(point => <div key={point}>
            <dt>{t(point)}</dt><dd data-point={point} dir="auto">{assessment[side][point]}</dd>
          </div>)}
        </dl>
      </article>)}
    </div>
    <dl>
      <div><dt>{t("disputed")}</dt><dd data-disputed dir="auto">{assessment.disputed}</dd></div>
      <div><dt>{t("missing")}</dt><dd data-missing dir="auto">{assessment.missing}</dd></div>
      {assessment.amendment && <div><dt>{t("amendment")}</dt><dd data-amendment dir="auto">{assessment.amendment}</dd></div>}
      {assessment.effect && <div><dt>{t("effect")}</dt><dd data-effect dir="auto">{assessment.effect}</dd></div>}
    </dl>
  </section>
}

export function RequestPreview({ preview, run }: { preview: SimulationPreview; run: Simulation }) {
  const t = useTranslations("simulation")
  const model = useTranslations("modelChat")
  const pounds = usePounds()
  const maximum = preview.calls.reduce((sum, call) => sum + call.maxPence, 0)
  function name(role: SimulationRole) {
    return role === "arbiter" ? t("arbiter") : t(role) + " · " + run.setup[role]
  }
  return <div data-simulation-preview className="simulation-preview">
    <p className="font-medium">{t("authorisation", { maximum: pounds(maximum), committed: pounds(preview.committedPence),
      limit: pounds(preview.limitPence) })}</p>
    <p>{t("disclosure")}</p>
    <div className={preview.calls.length > 1 ? "simulation-pair" : undefined}>
      {preview.calls.map(call => <article key={call.role} data-dispatch={call.role}>
        <h5><bdi>{name(call.role)}</bdi></h5>
        <p><bdi>{call.provider} · {call.model}</bdi> · {model(call.depth)}</p>
        <p>{model("destination", { origin: call.origin })}</p>
        <p className="simulation-note">{model("providerRetention", { days: call.retentionDays })}</p>
        <p>{model("volume", { bytes: call.bytes, charge: pounds(call.maxPence) })}</p>
        <details>
          <summary>{model("payload")}</summary>
          <h6>{t("instructions")}</h6>
          <pre data-instructions tabIndex={0}>{call.instructions}</pre>
          <h6>{t("input")}</h6>
          <pre data-input tabIndex={0}>{call.input}</pre>
        </details>
      </article>)}
    </div>
  </div>
}
