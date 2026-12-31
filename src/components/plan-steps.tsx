// SPDX-License-Identifier: AGPL-3.0-only
import { useTranslations } from "next-intl"
import { ArrowDown, ArrowUp } from "lucide-react"
import type { PlanAdvice, PlanKind } from "@/lib/chat-review-plan"
import { Button } from "./ui/button"

export function PlanSteps({ steps, available, select, disabled, advice = [] }: {
  steps: PlanKind[]
  available: readonly PlanKind[]
  select: (steps: PlanKind[]) => void
  disabled?: boolean
  advice?: PlanAdvice[]
}) {
  const t = useTranslations("reviewPlan")
  function move(index: number, offset: number) {
    const reordered = steps.slice()
    reordered.splice(index + offset, 0, ...reordered.splice(index, 1))
    select(reordered)
  }
  return <fieldset className="plan-steps" disabled={disabled}>
    <legend>{t(advice.length ? "advised" : "steps")}</legend>
    {available.map((kind, index) => {
      const checked = steps.includes(kind)
      const name = t("kind." + kind)
      return <div key={kind} data-selected={checked}>
        <label>
          <input type="checkbox" data-plan-step={kind} checked={checked} aria-label={t("select", { name })}
            onChange={() => select(checked ? steps.filter(item => item !== kind) : [...steps, kind])} />
          <span>{checked && (index + 1) + ". "}{name}
            <small>{advice.find(step => step.kind === kind)?.reason ?? t("hint." + kind)}</small>
          </span>
        </label>
        {checked && steps.length > 1 && <div className="plan-order">
          <Button type="button" size="icon-xs" variant="ghost" aria-label={t("up", { name })} disabled={!index} onClick={() => move(index, -1)}><ArrowUp /></Button>
          <Button type="button" size="icon-xs" variant="ghost" aria-label={t("down", { name })} disabled={index === steps.length - 1} onClick={() => move(index, 1)}><ArrowDown /></Button>
        </div>}
      </div>
    })}
  </fieldset>
}
