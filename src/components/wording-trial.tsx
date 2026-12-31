// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useEffect, useId, useRef } from "react"
import { ToggleGroup } from "@base-ui/react/toggle-group"
import { Toggle } from "@base-ui/react/toggle"
import { ArrowLeft, Columns2, Plus, RotateCcw } from "lucide-react"
import { useTranslations } from "next-intl"
import { Button } from "@/components/ui/button"
import { trialLimit } from "@/lib/wording-trial"
import { optionLimit } from "@/lib/wording-options"
import { Assessment, Findings, LocalFindings, Role, WordingDiff, type Panels } from "./wording-evidence"
import { WordingOptions, label, ProtectionSummary, OptionError } from "./wording-options"
import "./wording-trial.css"
import "./wording-options.css"

export { TrialTag } from "./wording-evidence"

function OptionPicker({ trial }: Pick<Panels, "trial">) {
  const t = useTranslations("wordingTrial.options")
  const multiple = trial.options.length > 1
  return <div className="wt-actions wo-picker">
    {multiple && <ToggleGroup className="wo-toggle" aria-label={t("switch")} value={[label(trial.index)]}
      onValueChange={([value]) => { if (value) trial.pick(trial.options.findIndex((_, i) => label(i) === value)) }}>
      {trial.options.map((_, i) => <Toggle key={i} value={label(i)} data-option-pick={label(i)}
        aria-label={t("name", { option: label(i) })}>{label(i)}</Toggle>)}
    </ToggleGroup>}
    {trial.options.length < optionLimit && <Button type="button" size="sm" variant="outline" data-option-add=""
      disabled={trial.pending === "running"} onClick={trial.add} aria-label={t("add")} title={t("add")}>
      <Plus data-icon="inline-start" aria-hidden="true" />{!multiple && t("add")}
    </Button>}
    {multiple && <Button type="button" size="sm" data-option-compare="" onClick={() => trial.pick(trial.index, true)}>
      <Columns2 data-icon="inline-start" aria-hidden="true" />{t("compare")}
    </Button>}
  </div>
}

export function WordingTrial(props: Panels & { close: () => void }) {
  if (!props.trial.comparing) return <SidePanel {...props} />
  return <>
    <div className="wt-panel" aria-hidden="true" />
    <WordingOptions trial={props.trial} locate={props.locate} />
  </>
}

function SidePanel({ trial, selected, close, locate }: Panels & { close: () => void }) {
  const t = useTranslations("wordingTrial")
  const id = useId()
  const panel = useRef<HTMLElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const { contract, clause } = trial.entry
  const locked = trial.pending === "running"
  const multiple = trial.options.length > 1
  const assessment = trial.assessments?.[trial.index]
  useEffect(() => { input.current?.focus({ preventScroll: true }) }, [trial.index])
  useEffect(() => {
    if (selected === trial.root || !selected) return
    const card = panel.current?.querySelector<HTMLElement>(`[data-trial-key="${CSS.escape(selected)}"]`)
    card?.scrollIntoView({ block: "nearest" })
  }, [trial.root, selected, trial.index])
  return <aside className="wt-panel" ref={panel} data-trial-panel="" aria-labelledby={id}>
    <div className="wt-heading">
      <Button type="button" size="icon-sm" variant="ghost" data-trial-close="" aria-label={t("close")} title={t("close")} onClick={close}>
        <ArrowLeft aria-hidden="true" />
      </Button>
      <div><small>{contract.title}</small><h3 id={id}>§ {clause.number} <bdi>{clause.title}</bdi></h3></div>
    </div>
    <div className="wt-compose">
      <Role trial={trial} />
      {multiple && <OptionPicker trial={trial} />}
      <div className="wt-row">
        <label htmlFor={id + "-text"}>{multiple ? t("options.name", { option: label(trial.index) }) : t("alternative")}</label>
        <Button type="button" variant="ghost" size="xs" disabled={locked || trial.wording === trial.original} onClick={() => {
          trial.reset()
          input.current?.focus()
        }}><RotateCcw data-icon="inline-start" aria-hidden="true" />{t("reset")}</Button>
      </div>
      <textarea ref={input} id={id + "-text"} rows={3} data-trial-input="" autoComplete="off" spellCheck={false} dir="auto"
        readOnly={locked} aria-invalid={trial.error === "long" || undefined} value={trial.wording}
        onChange={event => trial.edit(trial.index, event.target.value)} />
      {multiple && trial.error ? <OptionError error={trial.error} /> :
        trial.error === "long" ? <p role="status">{t("tooLong", { limit: trialLimit })}</p> :
        trial.valid ? <WordingDiff original={trial.original} wording={trial.wording.trim()} /> :
          <p className="wt-note">{t("hint", { count: trial.paths.size })}</p>}
      {!multiple && <OptionPicker trial={trial} />}
    </div>
    {trial.valid && <>
      {!multiple && <Assessment trial={trial} locate={locate} selected={selected} />}
      {multiple && <ProtectionSummary trial={trial} index={trial.index} />}
      {assessment && <section className="wt-local">
        <h4>{t("options.amendments")}</h4>
        <Findings trial={trial} locate={locate} selected={selected} findings={assessment.findings} />
      </section>}
      <div data-trial-local="" className="wt-local">
        <h4 aria-live="polite">{t("localTitle")} · {trial.local.length}</h4>
        <small>{trial.local.length ? t("scopeLocal") : t("noLocal")}</small>
        <LocalFindings trial={trial} local={trial.local} selected={selected} locate={locate} />
      </div>
    </>}
  </aside>
}
