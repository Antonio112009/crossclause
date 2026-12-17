// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useId, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { contractLink } from "@/lib/contract-links"
import {
  checkDraftIntegrity, checkStarterSections, integrityReviewFindings, integrityRulesVersion, type IntegrityStarter,
} from "@/lib/draft-integrity"
import type { ConfirmedDraft } from "@/lib/draft-save"

type Result = {
  revision: number
  coveredClauses: number
  starter: ReturnType<typeof checkStarterSections>
  findings: ReturnType<typeof integrityReviewFindings>
}

export function SavedDraftCheck({ saved, starter, href, unsaved, hidden }: {
  saved: ConfirmedDraft; starter?: IntegrityStarter; href: string; unsaved: boolean; hidden: boolean
}) {
  const [result, setResult] = useState<Result>()
  const runButton = useRef<HTMLButtonElement>(null)
  const heading = useId()
  const results = useId()

  function run() {
    const report = checkDraftIntegrity(saved.draft)
    const basis = checkStarterSections(saved.draft, starter)
    setResult({ revision: saved.revision, coveredClauses: report.coveredClauses, starter: basis,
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
      <p role="status">Revision {result.revision} · Rules version {integrityRulesVersion}</p>
      {result.revision !== saved.revision && <p role="status">Revision {saved.revision} is available to check.</p>}
      {unsaved && <p role="status">The editor has unsaved changes.</p>}
      <p>{result.coveredClauses} {result.coveredClauses === 1 ? "clause" : "clauses"} checked for empty bodies and unresolved references.</p>
      {result.starter && <p>{result.starter.title} starter structure · Version {result.starter.version}</p>}
      {result.findings.length > 0 ? <ul>
        {result.findings.map(finding => <li key={finding.id}>
          <div><strong>{finding.label}</strong><span>{finding.heading}</span></div>
          <a href={contractLink(href, { revision: result.revision, clause: finding.clause })}
            aria-label={"Open " + finding.heading + " in revision " + result.revision}>
            {finding.clause ? "Open clause" : "Open revision"}
          </a>
        </li>)}
      </ul> : <p>No structural findings in the checked clauses.</p>}
    </div>}
  </section>
}
