// SPDX-License-Identifier: AGPL-3.0-only
import { useTranslations } from "next-intl"
import { CheckCircle2, ChevronRight, CircleHelp, TriangleAlert } from "lucide-react"
import { lostProtection } from "@/lib/playbook-dashboard"
import type { Assessment, PlaybookEvidence } from "@/lib/playbook-intelligence"
import type { IntelligenceAccess } from "./playbook-intelligence"
import { Button } from "./ui/button"

export function Citations({ evidence, browse }: { evidence: PlaybookEvidence[]; browse?: IntelligenceAccess["browse"] }) {
  const t = useTranslations("playbooks.ai")
  return evidence.map(({ clause, quote }, i) => <blockquote key={i}>
    {browse ? <Button size="xs" variant="link" type="button" onClick={event => browse(clause, event.currentTarget)}>
      {t("clause", { number: clause })}<ChevronRight data-icon="inline-end" />
    </Button> : <small>{t("clause", { number: clause })}</small>}
    <p dir="auto">{quote}</p>
  </blockquote>)
}

const icons = { supported: CheckCircle2, conflict: TriangleAlert, unclear: CircleHelp, missing: CircleHelp }

export function PlaybookFindings({ findings, criteria, browse, selection, before }: {
  findings: Assessment[]
  criteria: string[]
  browse?: IntelligenceAccess["browse"]
  selection?: { chosen: number[]; toggle: (index: number) => void }
  before?: Assessment[]
}) {
  const pb = useTranslations("playbooks")
  const t = useTranslations("playbooks.ai")
  const repair = useTranslations("playbooks.repair")
  return <>
    <p className="plan-history" role="status">{t("attention", {
      count: findings.filter(item => item.verdict !== "supported").length, total: criteria.length,
    })}</p>
    <small>{t("limits")}</small>
    {findings.map(finding => {
      const Icon = icons[finding.verdict]
      const old = before?.find(row => row.criterion === finding.criterion)
      const change = old?.verdict === "supported" ?
        (finding.verdict === "supported" ? "unchanged" : "new") :
        (finding.verdict === "supported" ? "resolved" : "remaining")
      return <article key={finding.criterion} className="pi-finding" data-pi-finding={finding.verdict}>
        {old && <div data-pe-change={change} className="pe-change">
          <strong>{lostProtection(old, finding) ? pb("dashboard.loss") : repair("change." + change)}</strong>
          <small>{t("verdict." + old.verdict)}{old.severity !== "none" && " · " + pb("severity." + old.severity)} → {t("verdict." + finding.verdict)}{finding.severity !== "none" && " · " + pb("severity." + finding.severity)}</small>
        </div>}
        <strong className="pb-step"><Icon size={16} aria-hidden="true" />{t("verdict." + finding.verdict)}
          {finding.severity !== "none" && " · " + pb("severity." + finding.severity)}</strong>
        <h4 dir="auto">{criteria[finding.criterion - 1]}</h4>
        <p dir="auto">{finding.reason}</p>
        <Citations evidence={finding.evidence} browse={browse} />
        <div><strong>{t("next")}</strong><p dir="auto">{finding.next}</p></div>
        {selection && finding.verdict !== "supported" && <label className="plan-pause">
          <input data-pe-select={finding.criterion} type="checkbox" checked={selection.chosen.includes(finding.criterion)}
            onChange={() => selection.toggle(finding.criterion)} />
          {repair("include", { number: finding.criterion })}
        </label>}
      </article>
    })}
  </>
}
