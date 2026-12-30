// SPDX-License-Identifier: AGPL-3.0-only
import { useRef, useState } from "react"
import { useTranslations } from "next-intl"
import { CircleAlert, LockKeyhole, ShieldCheck } from "lucide-react"
import { Button } from "./ui/button"
import type { LedgerControl } from "./negotiation-history"
import type { LocalWarning } from "@/lib/negotiation-warnings"
import type { RedLine, StrategyFinding, StrategyRequest, StrategyResult } from "@/lib/negotiation-history"
import { negotiationBatchLimit } from "@/lib/negotiation"

export function Flags({ flags, rules }: { flags: LocalWarning[]; rules: RedLine[] }) {
  const t = useTranslations("negotiation.strategy")
  if (!flags.length) return null
  return <ul className="neg-flags">
    {flags.map(({ source, kind, rule, round, evidence, baseline, days, limit }, i) =>
      <li key={i} className="neg-warning" data-neg-flag={source} data-kind={kind}>
        <strong className="neg-line">
          <CircleAlert aria-hidden="true" />{kind === "custom" ? t("judgement") : t(`source.${source}`)}
          {rule && <> · {t("rule", { rule })}</>}{round && <> · {t("round", { round })}</>}
        </strong>
        <p>{t(`flags.${kind}`, { days: days ?? 0, limit: limit ?? 0 })}</p>
        {rule && (kind === "avoid" || kind === "protect") && <p dir="auto">{rules[rule - 1]?.value}</p>}
        {evidence && <p dir="auto">{evidence}</p>}
        {baseline && <p><strong>{t("baseline")}</strong> <bdi>{baseline}</bdi></p>}
      </li>)}
  </ul>
}

export function Findings({ findings }: { findings: StrategyFinding[] }) {
  const t = useTranslations("negotiation.strategy")
  if (!findings.length) return null
  return <section className="neg-assessment neg-stack" data-neg-strategy-results="">
    <h4 className="neg-line"><LockKeyhole aria-hidden="true" />{t("private")}</h4>
    {findings.map(({ source, status, evidence, risk, action, rule, round }, index) =>
      <div className="neg-stack neg-finding" key={index} data-neg-strategy-finding={status}>
        <strong className="neg-line">
          {t(`status.${status}`)} · {t(`source.${source}`)}
          {rule && <> · {t("rule", { rule })}</>}{round && <> · {t("round", { round })}</>}
        </strong>
        <blockquote dir="auto">{evidence}</blockquote>
        <p><strong>{t("risk")}</strong> <bdi>{risk}</bdi></p>
        <p><strong>{t("action")}</strong> <bdi>{action}</bdi></p>
      </div>)}
  </section>
}

type StrategyProps = {
  access: LedgerControl
  request: StrategyRequest
  result?: StrategyResult
  update: (result?: StrategyResult) => void
  includeReply: (checked: boolean) => void
  reply: string
  available: boolean
  incomplete: boolean
}

export function Strategy({ access, request, result, update, includeReply, reply, available, incomplete }: StrategyProps) {
  const t = useTranslations("negotiation.strategy")
  const negotiation = useTranslations("negotiation")
  const generator = useTranslations("companyExperience.generator")
  const semantic = useTranslations("semanticReview")
  const [pending, setPending] = useState<"preparing" | "sending">()
  const lock = useRef(false)
  const selected = request.points.length
  const ready = available && !!selected && !incomplete
  async function assess(approval?: string) {
    if (lock.current || access.busy || !ready) return
    lock.current = true
    access.setBusy(true)
    setPending(approval ? "sending" : "preparing")
    update()
    try {
      const outcome = await access.history.assess(request, approval)
      update(outcome)
    } catch {
      update({ status: approval ? "uncertain" : "unavailable" })
    } finally {
      setPending(undefined)
      access.setBusy(false)
      lock.current = false
    }
  }
  return <fieldset className="neg-sheet neg-stack" disabled={access.busy}>
    <h2><ShieldCheck aria-hidden="true" />{t("title")}</h2>
    <p>{t("scope")}</p>
    <p className="neg-small">{t("selection", { selected, limit: negotiationBatchLimit })}</p>
    {!available && <p className="neg-small">{t("noContext")}</p>}
    {incomplete && <p className="neg-warning">{t("incomplete")}</p>}
    {reply && <label className="neg-line neg-check">
      <input type="checkbox" data-neg-strategy-reply="" disabled={reply.length > 24000} checked={!!request.reply}
        onChange={event => includeReply(event.target.checked)} />{t("includeReply")}
    </label>}
    {reply.length > 24000 && <p className="neg-warning">{negotiation("rounds.longReply")}</p>}
    {pending && <p role="status">{semantic(pending)}</p>}
    {result?.status === "reviewed" && <p role="status">{negotiation("charged", { model: result.model, cost: (result.pence / 100).toFixed(2) })}</p>}
    {result?.status === "preview" ? <div className="neg-stack neg-preview" data-neg-strategy-request="">
      <p><strong>{result.provider} · {result.model}</strong><br />{result.origin}</p>
      <p>{generator("terms", { bytes: result.bytes, days: result.retentionDays, cost: (result.maxPence / 100).toFixed(2) })}</p>
      <p>{t("disclosure", { count: selected, previous: request.previous, policy: request.policy })}</p>
      {!!request.reply && <p className="neg-warning">{t("letter")}</p>}
      <details>
        <summary>{generator("outbound")}</summary>
        <pre tabIndex={0}>{result.instructions}</pre>
        <pre tabIndex={0}>{result.input}</pre>
      </details>
      <Button type="button" data-neg-strategy-confirm="" disabled={!ready} onClick={() => void assess(result.approval)}>{semantic("confirm")}</Button>
      <Button type="button" variant="ghost" onClick={() => update()}>{negotiation("cancel")}</Button>
    </div> : <>
      {result && result.status !== "reviewed" && <p role="alert" data-neg-strategy-error={result.status}>
        {["denied", "invalid", "withheld", "empty", "size"].includes(result.status)
          ? t(`errors.${result.status}`) : semantic(`errors.${result.status}`)}
      </p>}
      {!pending && <Button type="button" variant="outline" data-neg-strategy-preview="" disabled={!ready}
        onClick={() => void assess()}>{t("preview")}</Button>}
    </>}
  </fieldset>
}
