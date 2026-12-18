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
    <h3 id={heading}>Integrity check</h3>
    <div className="draft-check-actions">
      <Button ref={runButton} type="button" size="sm" variant="outline" aria-controls={result ? results : undefined}
        onClick={run}>{result ? "Run check again" : "Check saved revision"}</Button>
      {result && <Button type="button" size="sm" variant="ghost" onClick={() => { setResult(undefined); runButton.current?.focus() }}>Clear results</Button>}
    </div>
    {result && <div id={results} className="draft-check-results">
      <p role="status">Revision {result.checked.revision} · Rules version {integrityRulesVersion}</p>
      {result.checked.revision !== saved.revision && <p role="status">Revision {saved.revision} is available to check.</p>}
      {unsaved && <p role="status">The editor has unsaved changes.</p>}
      <p>{result.coveredClauses} {result.coveredClauses === 1 ? "clause" : "clauses"} checked for empty bodies and unresolved references.</p>
      <details className="space-y-2">
        <summary className="cursor-pointer text-sm font-medium">Review scope</summary>
        <dl className="space-y-1 text-sm">
          <div><dt>Governing law</dt><dd>{result.checked.governingLaw ?? "To be selected"}</dd></div>
          <div><dt>Intended execution date</dt><dd>{result.scope.execution ?? "To be supplied"}</dd></div>
          <div><dt>Assessment date</dt><dd>{result.scope.assessment ?? "To be supplied"}</dd></div>
          <div><dt>Legal pack</dt><dd>{result.scope.legalPack}</dd></div>
        </dl>
        <p>{result.scope.nextInput}</p>
      </details>
      {result.starter && <p>{result.starter.title} starter structure · Version {result.starter.version}</p>}
      {result.findings.length > 0 ? <ul>
        {result.findings.map(finding => <li key={finding.id}>
          <div><strong>{finding.label}</strong><span>{finding.heading}</span>
            {finding.clause && affected?.has(finding.clause) && <span className="font-semibold">{t("relatedEdit")}</span>}
          </div>
          <a href={contractLink(href, { revision: result.checked.revision, clause: finding.clause })}
            aria-label={"Open " + finding.heading + " in revision " + result.checked.revision}>
            {finding.clause ? "Open clause" : "Open revision"}
          </a>
        </li>)}
      </ul> : <p>No structural findings in the checked clauses.</p>}
    </div>}
  </section>
}
