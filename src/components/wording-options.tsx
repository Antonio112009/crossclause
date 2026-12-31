// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useEffect, useId, useRef } from "react"
import { ArrowDownRight, ArrowUpRight, ArrowLeftRight, ChevronDown, CircleHelp, Minus, Network, Plus, Trash2 } from "lucide-react"
import { useTranslations } from "next-intl"
import { Button } from "@/components/ui/button"
import { optionIds, optionLimit } from "@/lib/wording-options"
import { trialLimit, type TrialRole } from "@/lib/wording-trial"
import { Assessment, Findings, LocalFindings, Role, useLocalReason, WordingDiff, type Panels } from "./wording-evidence"

export const label = (index: number) => optionIds[index]
type Option = Pick<Panels, "trial"> & { index: number }
const icons = { stronger: ArrowUpRight, weaker: ArrowDownRight, mixed: ArrowLeftRight, uncertain: CircleHelp, unchanged: Minus }

export function OptionError({ error }: { error: string }) {
  const t = useTranslations("wordingTrial")
  return <p data-option-error="" role="status" className="wt-note">
    {error === "long" ? t("tooLong", { limit: trialLimit }) : t("options.errors." + error)}
  </p>
}

export function ProtectionSummary({ trial, index }: Option) {
  const t = useTranslations("wordingTrial")
  const reason = useLocalReason()
  const option = trial.options[index]
  const assessment = trial.assessments?.[index]
  const local = option.protection
  if (!local) return null
  const sides: TrialRole[] = trial.role === "supplier" ? ["supplier", "customer"] : ["customer", "supplier"]
  return <section className="wo-protection">
    <h4>{t(assessment ? "options.assessed" : "options.local")}</h4>
    {sides.map(side => {
      const { level } = assessment?.[side] ?? local[side]
      const Icon = icons[level]
      return <div key={side} data-party={side} data-level={level}>
        <div className="wt-row">
          <strong>{t(side)}{trial.role === side && <span className="wo-us"> · {t("options.us")}</span>}</strong>
          <span className="wo-level"><Icon size={15} aria-hidden="true" />{t("options.levels." + level)}</span>
        </div>
        <p dir="auto">{assessment?.[side].reason ?? reason("protection." + local[side].message, local[side].args)}</p>
      </div>
    })}
    {assessment && <details>
      <summary><ChevronDown size={14} aria-hidden="true" />{t("options.evidence")}</summary>
      <small>{t("original")}</small><blockquote dir="auto">{assessment.original}</blockquote>
      <small>{t("alternative")}</small><blockquote dir="auto">{assessment.alternative}</blockquote>
    </details>}
  </section>
}

function Column({ trial, index, locate }: Option & Pick<Panels, "locate">) {
  const t = useTranslations("wordingTrial")
  const id = useId()
  const option = trial.options[index]
  const assessment = trial.assessments?.[index]
  const name = t("options.name", { option: label(index) })
  const locked = trial.pending === "running"
  const linked = option.local.filter(item => item.key !== trial.root)
  const conflicts = [...new Set([...(assessment?.findings ?? []), ...linked]
    .filter(item => item.kind === "conflict").map(item => item.key))]
  const inspect: Panels["locate"] = key => {
    trial.pick(index)
    locate(key)
  }
  return <section data-option-column={label(index)} className="wo-column" aria-labelledby={id}>
    <div className="wt-compose">
      <div className="wt-row">
        <label id={id} htmlFor={id + "-input"}>{name}</label>
        <div className="wt-actions">
          <Button type="button" variant="outline" size="sm" data-option-show="" onClick={() => inspect(trial.root)}>
            <Network data-icon="inline-start" aria-hidden="true" />{t("options.map")}
          </Button>
          <Button type="button" variant="ghost" size="icon-sm" disabled={locked}
            data-option-remove="" onClick={() => trial.remove(index)}
            aria-label={t("options.remove", { option: label(index) })} title={t("options.remove", { option: label(index) })}>
            <Trash2 aria-hidden="true" />
          </Button>
        </div>
      </div>
      <textarea id={id + "-input"} rows={2} data-option-input="" dir="auto" spellCheck={false} autoComplete="off"
        value={option.wording} readOnly={locked} aria-invalid={!!option.error} onChange={event => trial.edit(index, event.target.value)} />
      {option.error ? <OptionError error={option.error} />
        : <WordingDiff original={trial.original} wording={option.wording.trim()} />}
      {!!conflicts.length && <div className="wt-actions wo-conflicts">
        <span>{t("conflict")}</span>
        {conflicts.map(key => {
          const { clause, contract } = trial.all.get(key)!
          return <button type="button" key={key} title={contract.title} data-option-conflict=""
            onClick={() => inspect(key)}>§ {clause.number} <bdi>{clause.title}</bdi></button>
        })}
      </div>}
    </div>
    {!option.error && <>
      <ProtectionSummary trial={trial} index={index} />
      {assessment && <section className="wo-edits">
        <h4>{t("options.amendments")}</h4>
        <Findings trial={trial} locate={inspect} findings={assessment.findings} />
      </section>}
      <section className="wo-related">
        <h4>{t("options.linked")} · {linked.length}</h4>
        {!linked.length && <small>{t("options.noLinks")}</small>}
        <LocalFindings trial={trial} local={linked} locate={inspect} />
      </section>
    </>}
  </section>
}

export function WordingOptions({ trial, locate }: Panels) {
  const t = useTranslations("wordingTrial")
  const heading = useRef<HTMLHeadingElement>(null)
  const { contract, clause } = trial.entry
  const id = useId()
  useEffect(() => { heading.current?.focus({ preventScroll: true }) }, [])
  return <section aria-labelledby={id} className="wt-panel wo-board" data-option-board="">
    <div className="wt-row wo-title">
      <div><small>{contract.title}</small>
        <h3 tabIndex={-1} ref={heading} id={id}>§ {clause.number} <bdi>{clause.title}</bdi></h3>
      </div>
      <div className="wt-actions">
        <Role trial={trial} />
        {trial.options.length < optionLimit && <Button type="button" variant="outline" size="sm" data-option-add=""
          disabled={trial.pending === "running"} onClick={trial.add}><Plus data-icon="inline-start" />{t("options.add")}</Button>}
      </div>
    </div>
    <div className="wo-basis">
      <strong>{t("original")}</strong>
      <p dir="auto" tabIndex={trial.original.length > 300 ? 0 : undefined}>{trial.original}</p>
    </div>
    {trial.validSet && <Assessment trial={trial} locate={locate} />}
    <div className="wo-columns" data-count={trial.options.length}>
      {trial.options.map((_, index) => <Column key={index} trial={trial} index={index} locate={locate} />)}
    </div>
    <small className="wo-note">{t("options.caution")}</small>
  </section>
}
