// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useId, useMemo, useRef, useState } from "react"
import { useTranslations } from "next-intl"
import { Button } from "@/components/ui/button"
import { clausesAffectedByEdits } from "@/lib/clause-impact"
import { contractLink } from "@/lib/contract-links"
import {
  checkDraftIntegrity, checkStarterSections, integrityReviewFindings, integrityRulesVersion, type IntegrityStarter,
} from "@/lib/draft-integrity"
import type { ConfirmedDraft } from "@/lib/draft-save"
import { localReviewScope } from "@/lib/review-scope"

type Result = {
  checked: ConfirmedDraft
  scope: ReturnType<typeof localReviewScope>
  coveredClauses: number
  starter: ReturnType<typeof checkStarterSections>
  findings: ReturnType<typeof integrityReviewFindings>
}

export function SavedDraftCheck({ saved, starter, href, unsaved, hidden }: {
  saved: ConfirmedDraft; starter?: IntegrityStarter; href: string; unsaved: boolean; hidden: boolean
}) {
  const t = useTranslations("draftCheck")
  const [result, setResult] = useState<Result>()
  const affected = useMemo(() => result && result.findings.length > 0 && result.checked.revision !== saved.revision
    ? clausesAffectedByEdits(result.checked.draft, saved.draft) : undefined, [result, saved])
  const runButton = useRef<HTMLButtonElement>(null)
  const heading = useId()
  const results = useId()

  function run() {
    const report = checkDraftIntegrity(saved.draft)
    const basis = checkStarterSections(saved.draft, starter)
    setResult({ checked: saved,
      scope: localReviewScope(saved.governingLaw, saved.reviewDates), coveredClauses: report.coveredClauses, starter: basis,
      findings: integrityReviewFindings(report.findings, basis?.missing ?? []) })
  }

  return <section className="draft-check" aria-labelledby={heading} hidden={hidden}>
    <h3 id={heading}>{t("title")}</h3>
    <div className="draft-check-actions">
      <Button ref={runButton} type="button" size="sm" variant="outline" aria-controls={result ? results : undefined}
        onClick={run}>{t(result ? "rerun" : "run")}</Button>
      {result && <Button type="button" size="sm" variant="ghost" onClick={() => { setResult(undefined); runButton.current?.focus() }}>{t("clear")}</Button>}
    </div>
    {result && <div id={results} className="draft-check-results">
      <p role="status">{t("revision", { revision: result.checked.revision, version: integrityRulesVersion })}</p>
      {result.checked.revision !== saved.revision && <p role="status">{t("newRevision", { revision: saved.revision })}</p>}
      {unsaved && <p role="status">{t("unsaved")}</p>}
      <p>{t("coverage", { count: result.coveredClauses })}</p>
      <details className="space-y-2">
        <summary className="cursor-pointer text-sm font-medium">{t("scope")}</summary>
        <dl className="space-y-1 text-sm">
          <div><dt>{t("law")}</dt><dd>{result.checked.governingLaw ?? t("lawPending")}</dd></div>
          <div><dt>{t("execution")}</dt><dd>{result.scope.execution ?? t("datePending")}</dd></div>
          <div><dt>{t("assessment")}</dt><dd>{result.scope.assessment ?? t("datePending")}</dd></div>
          <div><dt>{t("legalPack")}</dt><dd>{t("packUnavailable")}</dd></div>
        </dl>
        <p>{t(`nextSteps.${result.scope.nextStep}`, { dates: t(`dateLabels.${result.scope.datesNeeded}`) })}</p>
        <p>{t("markerExample")}</p>
      </details>
      {result.starter && <p>{t("starter", { title: result.starter.title, version: result.starter.version })}</p>}
      {result.findings.length > 0 ? <ul>
        {result.findings.map(finding => <li key={finding.id}>
          <div>
            <strong>{finding.kind === "broken-reference" ? t("brokenReference", { count: finding.count })
              : finding.kind === "unfilled-field" ? t("unfilledField", { count: finding.count })
              : finding.kind === "repeated-number" ? t("repeatedNumber", { number: finding.numbering.number })
              : t(finding.kind === "empty-clause" ? "emptyClause" : "missingSection")}</strong>
            <span>{finding.heading}</span>
            {finding.kind === "unfilled-field" && <span>{finding.fields.join(", ")}</span>}
            {finding.kind === "repeated-number" && <ul aria-label={t("relatedHeadings", { number: finding.numbering.number })}>
              {finding.numbering.others.map(item => <li key={item.clause}>
                <a href={contractLink(href, { revision: result.checked.revision, clause: item.clause })}>{item.heading}</a>
              </li>)}
            </ul>}
            {finding.clause && affected?.has(finding.clause) && <span className="font-semibold">{t("relatedEdit")}</span>}
          </div>
          <a href={contractLink(href, { revision: result.checked.revision, clause: finding.clause })}
            aria-label={t("findingLink", { heading: finding.heading, revision: result.checked.revision })}>
            {t(finding.clause ? "openClause" : "openRevision")}
          </a>
        </li>)}
      </ul> : <p>{t("noFindings")}</p>}
    </div>}
  </section>
}
