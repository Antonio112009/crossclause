// SPDX-License-Identifier: AGPL-3.0-only
import { useTranslations } from "next-intl"
import { CircleCheck, CirclePause, TriangleAlert } from "lucide-react"
import type { Playbook, checkPlaybook, pauseAfterStep } from "@/lib/agent-playbooks"
import type { PlanKind } from "@/lib/chat-review-plan"
import { Button } from "./ui/button"

export function PlaybookConditions({ item, checks, revision, acknowledged, setAcknowledged, locked, detach }: {
  item: Playbook; checks: ReturnType<typeof checkPlaybook>; revision: number
  acknowledged: boolean; setAcknowledged: (value: boolean) => void; locked: boolean; detach?: () => void
}) {
  const t = useTranslations("playbooks")
  const flagged = checks.filter(check => check.flagged)
  const ordered = [...flagged, ...checks.filter(check => !check.flagged)]
  return <section className="plan-history playbook-conditions" data-playbook-active={item.id}>
    <h4>{t("copied", { name: item.name, version: item.version })}</h4>
    <p>{t("pauseLabel")} · {t("pause." + item.pause)}</p>
    {(item.pause === "high" || item.pause === "issues") && <small>{t("pauseInfo")}</small>}
    {!!checks.length && <>
      <strong>{t("localRules", { revision })}</strong>
      <small>{t("limits")}</small>
      <ul>{ordered.map(({ rule, flagged, matches }, index) => <li key={index}
        data-playbook-condition="" data-flagged={flagged}>
        <strong>{flagged ? <TriangleAlert aria-hidden="true" /> : <CircleCheck aria-hidden="true" />}
          <bdi>{rule.name}</bdi></strong>
        <p>{t(flagged ? "flagged" : "clear")}{flagged && " · " + t("severity." + rule.severity)}</p>
        <p>{t(rule.mode === "required" ? "expected" : "avoid", { phrase: rule.phrase })}</p>
        <small>{matches.length ? matches.join(" · ") : t("missing")}</small>
      </li>)}</ul>
      {flagged.length > 0 && <label className="plan-pause">
        <input type="checkbox" checked={acknowledged} disabled={locked} data-playbook-ack=""
          onChange={event => setAcknowledged(event.target.checked)} />
        {t("ack")}
      </label>}
    </>}
    {detach && <Button type="button" size="sm" variant="link" disabled={locked} data-playbook-detach=""
      onClick={detach}>{t("discard")}</Button>}
  </section>
}

export function PlaybookPauseNotice({ reason, step, next }: {
  reason: NonNullable<ReturnType<typeof pauseAfterStep>>; step: PlanKind; next: PlanKind
}) {
  const t = useTranslations("playbooks")
  const plan = useTranslations("reviewPlan")
  return <div className="plan-history playbook-stop" data-playbook-paused={reason.reason} role="status">
    <strong><CirclePause aria-hidden="true" />{t("pauseTitle", { step: plan("kind." + step) })}</strong>
    <p>{t("pauseReason." + reason.reason)}</p>
    {reason.text && <p dir="auto" tabIndex={0} aria-label={t("results")}>{reason.text}</p>}
    <small>{t("upcoming", { step: plan("kind." + next) })}</small>
  </div>
}
