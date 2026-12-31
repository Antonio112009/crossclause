// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useLayoutEffect, useRef } from "react"
import { useTranslations } from "next-intl"
import { RequestPreview } from "@/components/simulation-record"
import { Button } from "@/components/ui/button"
import type { PlanSimulationStage } from "@/lib/plan-simulation"
import { simulationStep } from "@/lib/simulation"

export function PlanSimulation({ stage, busy, approve }: {
  stage: PlanSimulationStage
  busy: boolean
  approve: (approval: string) => void
}) {
  const t = useTranslations("simulation")
  const heading = useRef<HTMLHeadingElement>(null)
  const { simulation: run, preview } = stage
  const { assessment, round } = simulationStep(run)
  useLayoutEffect(() => {
    heading.current?.focus({ preventScroll: true })
    heading.current?.scrollIntoView({ block: "nearest" })
  }, [preview.approval])

  return <section key={preview.approval} data-plan-simulation={assessment ? "arbiter" : round}
    className="grid min-w-0 gap-2 [&_article]:mt-2 [&_article]:border-t [&_article]:border-border [&_article]:pt-2 [&_h5]:font-semibold">
    <h4 ref={heading} tabIndex={-1} className="text-primary">
      {t("title")} · {assessment ? t("assessment") : t("round", { round })}
    </h4>
    <p dir="auto" className="whitespace-pre-wrap">{run.setup.issue}</p>
    <p className="plan-info">{t(assessment ? "assessmentHelp" : "roundHelp")}</p>
    {run.statements.map(item => <details key={item.round + item.side}>
      <summary className="cursor-pointer font-medium text-primary">
        {t("round", { round: item.round })} · {t(item.side)} · {run.setup[item.side]}
      </summary>
      <p className="plan-info">{item.model}</p>
      <p dir="auto" className="whitespace-pre-wrap">{item.argument}</p>
      {item.citations.map(citation => <blockquote key={citation.clause} dir="auto" className="plan-info mt-1">
        {citation.label} · {citation.quote}
      </blockquote>)}
    </details>)}
    <div className="plan-call min-w-0">
      <RequestPreview preview={preview} run={run} />
    </div>
    <Button data-plan-approve-stage="" type="button" size="sm" disabled={busy} onClick={() => approve(preview.approval)}>
      {t(assessment ? "confirmAssessment" : "confirmRound")}
    </Button>
  </section>
}
