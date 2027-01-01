// SPDX-License-Identifier: AGPL-3.0-only
import { useTranslations } from "next-intl"
import type { PlanCall } from "@/lib/chat-review-plan"

export function ExactRequest({ call }: { call: PlanCall }) {
  const t = useTranslations("reviewPlan")
  const model = useTranslations("modelChat")
  const chat = useTranslations("documentChat")
  return <div className="plan-call">
    <p>{call.provider} · {call.model} · {model(call.depth)}</p>
    <p>{call.origin}</p>
    {call.wholeSelection && <p className="font-medium">{chat("wholeSelection")}</p>}
    <p>{t("disclosure", { bytes: call.bytes, days: call.retentionDays })}</p>
    <details>
      <summary>{t("preview")}</summary>
      <strong>{t("instructions")}</strong><pre>{call.instructions}</pre>
      <strong>{t("payload")}</strong><pre>{call.input}</pre>
    </details>
  </div>
}
