// SPDX-License-Identifier: AGPL-3.0-only
import { randomUUID } from "node:crypto"
import Link from "next/link"
import { notFound } from "next/navigation"
import { getTranslations } from "next-intl/server"
import { ArrowLeft } from "lucide-react"
import { workspaceIdentity } from "@/app/_identity"
import { DraftingScheduleLinks, DraftingScheduleSources } from "@/components/drafting-schedule-sources"
import { IdentityShell, IdentityUnavailable } from "@/components/identity-shell"
import { SignOutButton } from "@/components/identity-forms"
import { buttonVariants } from "@/components/ui/button"
import { noteReasons } from "@/lib/clause-notes"
import { contractLink } from "@/lib/contract-links"
import { draftingQuestionCopy, inspectionPeriodQuestion, schedulePrecedenceQuestion } from "@/lib/drafting-questions"
import {
  findingCategories, findingSeverities, integrityClauseChecks, integrityCleanResult, integrityCoverageGaps,
  integrityRulesVersion, integritySnapshotQuery, parseIntegrityRulesVersion, structuralFindingEvidence, supportedIntegrityRulesVersions, type RepeatedClauseNumber,
} from "@/lib/draft-integrity"
import { listDiscussionColleagues, listNotesOnRemovedClauses } from "@/server/contract-notes"
import { readSnapshotDraftingQuestions } from "@/server/drafting-decisions"
import { listDraftingScheduleEvidence } from "@/server/drafting-schedule-sources"
import { integrityCheck, isPendingIntegrityRun, listIntegrityRuns, type IntegrityRun } from "@/server/integrity-runs"
import { readSnapshotIntegrity } from "@/server/snapshot-integrity"
import { validUuid } from "@/server/organisations"
import { integrityDecisionOutcomes, isIntegrityDecisionOutcome, type IntegrityDecision } from "@/lib/integrity-decisions"
import { changeIntegrityRun, saveFindingAssignment, saveFindingDecision } from "./actions"
import { IntegrityRunForm } from "./integrity-run-form"
import { IntegrityRunProgress } from "./integrity-run-progress"
import { FindingDecisionForm } from "./finding-decision-form"
import { FindingAssignmentForm } from "./finding-assignment-form"

const responsibilityFilters = ["mine", "assigned", "unassigned"] as const

const entryDate = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" })

const savedCheckLabels = { clauses: "Clause integrity", starter: "Starter structure" } as const
const savedCheckProgress = { queued: "Waiting for worker", running: "Run in progress", failed: "Run failed", cancelled: "Cancelled" } as const
const starterCoverageGaps = {
  "no-starter": "Not applicable · No bundled starter",
  "version-unavailable": "Missing data · Saved starter version unavailable",
} as const

type SavedCheck = keyof typeof savedCheckLabels

function savedCheckOutcome(run: IntegrityRun, check: SavedCheck) {
  if (!(run.checks & integrityCheck[check])) return "Not selected"
  if (run.status !== "completed") return savedCheckProgress[run.status]
  if (check === "clauses") return typeof run.result?.checkedClauses === "number" ? "Completed" : "Result unavailable"
  if (run.result?.starter === "checked") return "Completed"
  return run.result?.starterGap ? starterCoverageGaps[run.result.starterGap] : "Starter result unavailable"
}

function RepeatedNumberEvidence({ numbering, href, revision }: { numbering: RepeatedClauseNumber; href: string; revision: number }) {
  return <div>
    <p>Other headings using {numbering.number}</p>
    <ul className="list-disc ps-5">{numbering.others.map(item => <li key={item.clause}>
      <Link href={contractLink(href, { revision, clause: item.clause })}>{item.heading}</Link>
    </li>)}</ul>
  </div>
}

function SavedScheduleChecks({ run, contractHref }: { run: IntegrityRun; contractHref: string }) {
  if (!run.scheduleInputs.length) return null
  const results = new Map(run.result?.schedules?.map(item => [item.linkId, item]))
  const rulesVersion = parseIntegrityRulesVersion(run.rulesVersion)
  const project = contractHref.slice(0, contractHref.lastIndexOf("/contracts/"))
  return <section className="space-y-2" aria-label="Schedule check results">
    <strong>Selected schedules</strong>
    <ul className="discussion-history">
      {run.scheduleInputs.map(schedule => {
        const input = schedule.contractId && schedule.revision !== null
          ? { href: project + "/contracts/" + schedule.contractId, revision: schedule.revision } : null
        const result = results.get(schedule.linkId)
        const outcome = run.status !== "completed" ? savedCheckProgress[run.status]
          : result?.status === "completed" ? "Completed"
            : result?.status === "failed" ? "Check failed" : "Schedule result unavailable"
        return <li key={schedule.linkId} className="space-y-1">
          {input ? <Link href={contractLink(input.href, { revision: input.revision })}>
            {schedule.title} · {schedule.name} · Revision {input.revision}
          </Link> : <strong>Linked schedule unavailable</strong>}
          <p>{outcome}</p>
          {input && result?.status === "completed" && <>
            <p>Clauses checked · {result.checkedClauses}</p>
            <p>{result.findingCount} {result.findingCount === 1 ? "finding" : "findings"}</p>
            {result.findingCount > result.findings.length && <p>
              Showing the first {result.findings.length} findings. {schedule.snapshotId && rulesVersion &&
                <Link href={input.href + "/checks?" + integritySnapshotQuery(schedule.snapshotId, rulesVersion)}>Open full schedule report</Link>}
            </p>}
            {result.findings.length > 0 && <ul className="discussion-history">
              {result.findings.map(finding => <li key={finding.id}>
                <Link href={contractLink(input.href, { revision: input.revision, clause: finding.clause })}>
                  {finding.label} · {finding.heading}
                </Link>
                {finding.fields?.length ? <p>{finding.fields.join(", ")}</p> : null}
                {finding.numbering && <RepeatedNumberEvidence numbering={finding.numbering} href={input.href} revision={input.revision} />}
              </li>)}
            </ul>}
          </>}
        </li>
      })}
    </ul>
  </section>
}

function ReviewDecision({ entry }: { entry: IntegrityDecision }) {
  return <>
    <p><strong>{integrityDecisionOutcomes[entry.outcome]}</strong> · {entry.author} ·{" "}
      <time dateTime={entry.recordedAt.toISOString()}>{entryDate.format(entry.recordedAt)} UTC</time></p>
    <p className="clause-note-body">{entry.reason}</p>
  </>
}

export default async function IntegrityPage({ params, searchParams }: {
  params: Promise<{ organisationId: string; projectId: string; contractId: string }>
  searchParams: Promise<{ snapshot?: string | string[]; type?: string | string[]; severity?: string | string[]; decision?: string | string[]; responsibility?: string | string[]; rules?: string | string[] }>
}) {
  const { organisationId, projectId, contractId } = await params
  const { snapshot: snapshotId, type, severity, decision, responsibility, rules } = await searchParams
  const rulesVersion = parseIntegrityRulesVersion(rules)
  if (rulesVersion === null || typeof snapshotId !== "string" || ![organisationId, projectId, contractId, snapshotId].every(validUuid)) notFound()

  if ((type !== undefined && (typeof type !== "string" || (type && !Object.hasOwn(findingCategories, type)))) ||
    (severity !== undefined && (typeof severity !== "string" || (severity && !Object.hasOwn(findingSeverities, severity)))) ||
    (decision !== undefined && decision !== "" && decision !== "open" &&
      (!isIntegrityDecisionOutcome(decision) || decision === "reopened")) ||
    (responsibility !== undefined && responsibility !== "" &&
      !responsibilityFilters.some(filter => filter === responsibility))) notFound()
  const identity = await workspaceIdentity(organisationId)
  if (!identity) return <IdentityUnavailable />
  const scope = { organisationId, projectId, contractId, actorId: identity.actor.id }
  const pool = identity.runtime.applicationPool
  const checklist = await Promise.all([
    readSnapshotIntegrity(pool, scope, snapshotId, { rulesVersion }), listIntegrityRuns(pool, scope, snapshotId),
  ]).catch(() => undefined)
  if (!checklist) return <IdentityUnavailable />
  const [report, runs] = checklist
  if (!report) notFound()
  const { contractHref, snapshot, title, governingLaw, reviewScope, coveredClauses, findings, starter, decisions, canDecide, canRun, canExport, sectionCoverage, scheduleCoverage, previous, templateInputs, requiredSections, assignments, markerExcerpts, referenceExcerpts } = report
  const questionState = readSnapshotDraftingQuestions(pool, scope, snapshot.revision, report.questionPrompts).catch(() => null)
  const [questions, inspectionSources, removedNotes, questionText, assignmentText, colleagues, findingText, outlineText, progressText] = await Promise.all([
    questionState,
    questionState.then(result => result?.outstanding.some(question => question.id === inspectionPeriodQuestion)
      ? listDraftingScheduleEvidence(pool, scope, snapshot.revision, { snapshotId: snapshot.id, includeInspection: true })
        .then(evidence => evidence.inspectionSources).catch(() => undefined) : undefined),
    listNotesOnRemovedClauses(pool, scope, snapshot.revision).catch(() => null),
    getTranslations("draftingDecisions"), getTranslations("findingAssignment"),
    canDecide && findings.length ? listDiscussionColleagues(pool, scope).catch(() => null) : [],
    getTranslations("findingStatus"), getTranslations("outlineCoverage"), getTranslations("integrityProgress"),
  ])
  const assignees = colleagues && [{ id: identity.actor.id, name: identity.actor.name }, ...colleagues]
  const assignmentLabels = {
    change: assignmentText("change"), label: assignmentText("label"), save: assignmentText("save"),
    unassigned: assignmentText("unassigned"), removed: assignmentText("removed"),
  }
  const watch = new URLSearchParams({ snapshot: snapshot.id })
  for (const run of runs.filter(run => isPendingIntegrityRun(run.status))) {
    watch.append("run", `${run.id}:${run.status}`)
  }
  const progressHref = watch.has("run") ? `${contractHref}/checks/progress?${watch}` : null
  const runIds = new Set(runs.map(run => run.id))
  const retried = new Set(runs.map(run => run.retryOf))
  const previousByFinding = new Map(previous.map(item => [item.finding, item]))
  const visible = findings.filter(finding => {
    const latest = decisions.get(finding.id)?.[0]?.outcome
    const status = !latest || latest === "reopened" ? "open" : latest
    const assignee = assignments.get(finding.id)?.[0]?.assigneeId ?? null
    const matchesResponsibility = !responsibility || (responsibility === "mine" && assignee === scope.actorId) ||
      (responsibility === "assigned" && assignee !== null) || (responsibility === "unassigned" && assignee === null)
    return (!type || finding.kind === type) && (!severity || finding.severity === severity) &&
      (!decision || status === decision) && matchesResponsibility
  })

  return <IdentityShell wide actions={<SignOutButton />}>
    <Link href={`${contractHref}/versions#snapshot-${snapshot.id}`} className="workspace-back">
      <ArrowLeft size={16} aria-hidden="true" /> Back to version history
    </Link>
    <header className="workspace-intro">
      <h1>Integrity check</h1>
      <p>{title} · {snapshot.name} · Revision {snapshot.revision} · Rules version {rulesVersion}</p>
      {supportedIntegrityRulesVersions.filter(version => version !== rulesVersion).map(version =>
        <Link key={version} href={contractHref + "/checks?" + integritySnapshotQuery(snapshot.id, version)}
          className="block w-fit underline">Open rules version {version}</Link>)}
      {canExport && <a href={contractHref + "/checks/report?" + integritySnapshotQuery(snapshot.id, rulesVersion)} download
        className={buttonVariants({ variant: "outline", className: "mt-3" })}>Download Markdown report</a>}
    </header>
    <section className="workspace-projects" aria-labelledby="integrity-scope-title">
      <h2 id="integrity-scope-title">Review scope</h2>
      <p>Governing law · {governingLaw ?? "To be selected"}</p>
      <p>Intended execution date · {reviewScope.execution ?? "To be supplied"}</p>
      <p>Assessment date · {reviewScope.assessment ?? "To be supplied"}</p>
      <p>{reviewScope.checks} · Legal pack {reviewScope.legalPack.toLowerCase()}</p>
      <p className="projects-empty">{reviewScope.nextInput}</p>
    </section>
    <section className="workspace-projects" aria-labelledby="integrity-coverage-title">
      <h2 id="integrity-coverage-title">Coverage</h2>
      <p>{coveredClauses} {coveredClauses === 1 ? "clause" : "clauses"} checked for {integrityClauseChecks(rulesVersion)}.</p>
      <details className="space-y-2">
        <summary id="section-coverage-label">Coverage by section</summary>
        <ul className="list-disc ps-5" aria-labelledby="section-coverage-label">
          {sectionCoverage.map(section => <li key={section.clause}>
            <Link className="underline" href={contractLink(contractHref, { revision: snapshot.revision, clause: section.clause })}>
              {section.heading}
            </Link>
            {" · "}{section.summary}
          </li>)}
        </ul>
      </details>
      {starter ? <p>Starter structure · {starter.title} · Version {starter.version}</p> :
        <p>Starter structure is unavailable for this snapshot.</p>}
      <p className="projects-empty">{integrityCoverageGaps}</p>
      {templateInputs ? <>
        <h3>Required drafting inputs</h3>
        <p>{templateInputs.name} · Version {templateInputs.version}</p>
        <p className="projects-empty">These statuses describe the drafting brief for revision {snapshot.revision}.</p>
        {templateInputs.fields.length ? <dl>
          {templateInputs.fields.map(field => <div key={field.name} className="flex flex-wrap gap-x-2">
            <dt>{field.label}</dt><dd className="font-medium">{field.status}</dd>
          </div>)}
        </dl> : <p>This template version has no required drafting inputs.</p>}
      </> : templateInputs === undefined && <p role="status">Required drafting inputs are unavailable. Reopen this report to check.</p>}
      {requiredSections ? <section aria-labelledby="required-outline-heading">
        <h3 id="required-outline-heading">{outlineText("title")}</h3>
        <p>{outlineText("version", { name: requiredSections.name, version: requiredSections.version })}</p>
        <ul className="list-disc ps-5">
          {requiredSections.sections.map(section => {
            const original = section.number + ". " + section.heading
            return <li key={section.clause}>
              {section.currentHeading === null ? original :
                <Link className="underline" href={contractLink(contractHref, { revision: snapshot.revision, clause: section.clause })}>
                  {original}
                </Link>}
              {" · "}{outlineText(section.currentHeading === null ? "missing" : "present")}
              {section.currentHeading !== null && section.currentHeading !== section.heading &&
                <>{" · "}{outlineText("renamed", { heading: section.currentHeading })}</>}
            </li>
          })}
        </ul>
      </section> : requiredSections === undefined && <p role="status">{outlineText("unavailable")}</p>}
      <h3>Linked schedules</h3>
      <p>{scheduleCoverage.summary}</p>
      {scheduleCoverage.schedules.length > 0 && <ul className="list-disc ps-5">
        {scheduleCoverage.schedules.map(schedule => <li key={`${schedule.contractId}:${schedule.snapshotId}`}>
          <Link href={schedule.href}>{schedule.title} · {schedule.name} · Revision {schedule.revision}</Link>
        </li>)}
      </ul>}
    </section>
    {questions !== undefined && <section className="workspace-projects" aria-labelledby="review-questions-title">
      <h2 id="review-questions-title">{questionText("review.title")}</h2>
      {questions === null ? <p role="status">{questionText("review.unavailable")}</p>
        : questions.outstanding.length ? <ul className="organisation-list">
          {questions.outstanding.map(question => <li key={question.id} className="version-row">
            <div className="organisation-title">
              <strong>{draftingQuestionCopy(question, "text", questionText)}</strong>
              <span>{questionText(question.status === "needsReview" ? "needsReview" : `review.${question.status}`)} · {question.heading}</span>
              {question.status === "needsReview" && <p>{questionText("inspectionPeriodChanged")}</p>}
              {question.id === inspectionPeriodQuestion && <DraftingScheduleSources sources={inspectionSources} />}
              {question.id === schedulePrecedenceQuestion && <DraftingScheduleLinks sources={scheduleCoverage.schedules.map(schedule => ({
                id: `${schedule.contractId}:${schedule.snapshotId}`, title: schedule.title, snapshot: schedule.name, revision: schedule.revision, href: schedule.href,
              }))} />}
            </div>
            {question.target && <Link href={contractLink(contractHref, { revision: snapshot.revision, clause: question.target })}>
              {questionText("review.clause", { revision: snapshot.revision })}
            </Link>}
          </li>)}
        </ul> : <p className="projects-empty">{questionText(questions.hasPrompts ? "review.empty" : "review.noPrompts")}</p>}
    </section>}
    {(removedNotes === null || removedNotes.length > 0) && <section className="workspace-projects" aria-labelledby="removed-review-notes-title">
      <h2 id="removed-review-notes-title">Notes on clauses missing from this revision</h2>
      {removedNotes === null ? <p role="status">Could not load notes. Refresh this page to try again.</p> :
        <ul className="organisation-list">
          {removedNotes.map(note => <li key={note.id} className="version-row">
            <div className="organisation-title">
              <strong>{noteReasons[note.reason]}</strong>
              <span>{note.author} · Revision {note.revision}</span>
            </div>
            <div className="version-actions">
              <Link href={`${contractHref}/notes#note-${note.id}`}>Open discussion</Link>
              <Link href={contractLink(contractHref, { revision: note.revision, clause: note.clause,
                note: note.hasSelection ? note.id : undefined })}>Original clause</Link>
            </div>
          </li>)}
        </ul>}
    </section>}
    <section className="workspace-projects" aria-labelledby="integrity-runs-title">
      <h2 id="integrity-runs-title">Saved check runs</h2>
      <p>Run structural checks on this fixed revision or its linked schedules. The checks run locally.</p>
      {canRun && rulesVersion !== integrityRulesVersion && <p>New runs use rules version {integrityRulesVersion}.</p>}
      {progressHref && <IntegrityRunProgress key={progressHref} href={progressHref}
        watching={progressText("watching")} delayed={progressText("delayed")} />}
      {canRun && <IntegrityRunForm key={runs.find(run => run.requestedByMe)?.id ?? snapshot.id} operation="queue"
        schedules={scheduleCoverage.schedules} action={changeIntegrityRun.bind(null, organisationId, projectId, contractId, snapshot.id, randomUUID(), "queue")} />}
      {runs.length > 0 && <>
        <form method="get" className="my-3">
          <input type="hidden" name="snapshot" value={snapshot.id} />
          {rulesVersion !== integrityRulesVersion && <input type="hidden" name="rules" value={rulesVersion} />}
          {type && <input type="hidden" name="type" value={type} />}
          {severity && <input type="hidden" name="severity" value={severity} />}
          {decision && <input type="hidden" name="decision" value={decision} />}
          {responsibility && <input type="hidden" name="responsibility" value={responsibility} />}
          <button type="submit" className={buttonVariants({ variant: "outline" })}>Refresh run status</button>
        </form>
        <ol className="organisation-list">
          {runs.map(run => <li key={run.id} id={`check-run-${run.id}`} className="version-row">
            <div className="organisation-title">
              <strong className="capitalize" role="status">{run.status}</strong>
              <p>Revision {run.revision} · Rules version {run.rulesVersion} · Executor version {run.executorVersion} · Parameter version {run.parametersVersion} ·{" "}
                <time dateTime={run.requestedAt.toISOString()}>{entryDate.format(run.requestedAt)} UTC</time></p>
              <dl className="space-y-1">
                {(Object.keys(savedCheckLabels) as SavedCheck[]).map(check => <div key={check} className="flex flex-wrap gap-x-2">
                  <dt>{savedCheckLabels[check]}</dt><dd>{savedCheckOutcome(run, check)}</dd>
                </div>)}
              </dl>
              {run.retryOf && <p>{runIds.has(run.retryOf)
                ? <Link href={`#check-run-${run.retryOf}`}>{run.retryOfSchedules ? "Retry of failed schedule checks" : "Retry of failed run"}</Link>
                : run.retryOfSchedules ? "Retry of failed schedule checks" : "Retry of a previous failed run"}</p>}
              <SavedScheduleChecks run={run} contractHref={contractHref} />
              {run.result && <details>
                <summary>{run.result.findings.length} {run.result.findings.length === 1 ? "finding" : "findings"}</summary>
                {run.result.checkedClauses !== null && <p>Clauses checked · {run.result.checkedClauses}</p>}
                {run.result.findings.length > 0 && <ul className="discussion-history">
                  {run.result.findings.map(finding => <li key={finding.id}>
                    <Link href={contractLink(contractHref, { revision: run.revision, clause: finding.clause })}>
                      {finding.label} · {finding.heading}
                    </Link>
                    {finding.kind === "unfilled-field" && <p>{finding.fields.join(", ")}</p>}
                    {finding.kind === "repeated-number" && <RepeatedNumberEvidence numbering={finding.numbering} href={contractHref} revision={run.revision} />}
                    <p>{finding.consequence}</p>
                  </li>)}
                </ul>}
              </details>}
            </div>
            {canRun && run.requestedByMe && isPendingIntegrityRun(run.status) &&
              <IntegrityRunForm operation="cancel"
                action={changeIntegrityRun.bind(null, organisationId, projectId, contractId, snapshot.id, run.id, "cancel")} />}
            {canRun && run.retryable && !retried.has(run.id) && <IntegrityRunForm operation={run.status === "completed" ? "retry-schedules" : "retry"}
              action={changeIntegrityRun.bind(null, organisationId, projectId, contractId, snapshot.id, run.id, "retry")} />}
          </li>)}
        </ol>
      </>}
    </section>
    <section className="workspace-projects" aria-labelledby="integrity-findings-title">
      <h2 id="integrity-findings-title">Findings</h2>
      {findings.length > 0 && <form method="get" className="integrity-filters">
        <input type="hidden" name="snapshot" value={snapshot.id} />
        {rulesVersion !== integrityRulesVersion && <input type="hidden" name="rules" value={rulesVersion} />}
        <div className="identity-input">
          <label htmlFor="integrity-type">Finding type</label>
          <select id="integrity-type" name="type" defaultValue={type ?? ""}>
            <option value="">All types</option>
            {Object.entries(findingCategories).filter(([id]) => (id !== "unfilled-field" || rulesVersion >= 3) && (id !== "repeated-number" || rulesVersion >= 4))
              .map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
        </div>
        <div className="identity-input">
          <label htmlFor="integrity-severity">Severity</label>
          <select id="integrity-severity" name="severity" defaultValue={severity ?? ""}>
            <option value="">All severities</option>
            {Object.entries(findingSeverities).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
        </div>
        <div className="identity-input">
          <label htmlFor="integrity-decision">{findingText("label")}</label>
          <select id="integrity-decision" name="decision" defaultValue={decision ?? ""}>
            <option value="">{findingText("all")}</option>
            <option value="open">{findingText("open")}</option>
            {Object.keys(integrityDecisionOutcomes).filter(id => id !== "reopened").map(id =>
              <option key={id} value={id}>{findingText(id)}</option>)}
          </select>
        </div>
        <div className="identity-input">
          <label htmlFor="integrity-responsibility">{findingText("responsibility.label")}</label>
          <select id="integrity-responsibility" name="responsibility" defaultValue={responsibility ?? ""}>
            <option value="">{findingText("responsibility.all")}</option>
            {responsibilityFilters.map(filter => <option key={filter} value={filter}>{findingText(`responsibility.${filter}`)}</option>)}
          </select>
        </div>
        <button type="submit" className={buttonVariants({ variant: "outline" })}>Filter findings</button>
      </form>}
      {colleagues === null && <p role="status">{assignmentText("directoryUnavailable")}</p>}
      {visible.length ? <ul className="organisation-list">
        {visible.map(finding => {
          const [current, ...earlier] = decisions.get(finding.id) ?? []
          const previousDecision = previousByFinding.get(finding.id)
          const assignmentHistory = assignments.get(finding.id) ?? []
          const currentAssignment = assignmentHistory[0]
          const evidence = structuralFindingEvidence(finding.kind)
          return <li key={finding.id} id={"finding-" + finding.id} className="version-row">
            <div className="organisation-title">
              <strong>{finding.label}</strong>
              <span>{finding.heading}</span>
              <span className="integrity-finding-severity">{findingSeverities[finding.severity]}</span>
              {finding.kind === "broken-reference" && <section aria-label="Referring passages" className="space-y-2">
                {(referenceExcerpts.get(finding.id) ?? []).map(({ missingReference, before, label, after }) =>
                  <blockquote key={missingReference} className="rounded-md border border-border bg-muted px-3 py-2 text-sm wrap-anywhere">
                    <Link className="text-primary underline-offset-2 hover:underline" href={contractLink(contractHref, {
                      revision: snapshot.revision, clause: finding.clause, missingReference,
                    })}>{before}<strong>{label}</strong>{after}</Link>
                  </blockquote>)}
              </section>}
              {finding.kind === "unfilled-field" && <>
                <p>{finding.fields.join(", ")}</p>
                <div className="flex flex-wrap gap-x-3 gap-y-1">
                  {markerExcerpts.get(finding.id)?.map(({ marker, text }) =>
                    <Link key={marker} className="stored-project-link" href={contractLink(contractHref, {
                      revision: snapshot.revision, clause: finding.clause, marker,
                    })}>{text}</Link>)}
                </div>
              </>}
              {finding.kind === "repeated-number" && <RepeatedNumberEvidence numbering={finding.numbering} href={contractHref} revision={snapshot.revision} />}
              <p>{finding.consequence}</p>
              <p>{finding.next}</p>
              <details className="snapshot-signing-form">
                <summary>Basis and certainty</summary>
                <dl className="space-y-2 py-2 text-sm">
                  <div><dt className="font-medium">Evidence checked</dt><dd>{evidence.checked}</dd></div>
                  <div><dt className="font-medium">What the check establishes</dt><dd>{evidence.established}</dd></div>
                  <div><dt className="font-medium">For the reviewer</dt><dd>{evidence.reviewerJudgement}</dd></div>
                </dl>
              </details>
              {currentAssignment && <p>{currentAssignment.assignee === null ? assignmentText("unassigned") :
                assignmentText("assigned", { name: currentAssignment.assignee })}</p>}
              {assignmentHistory.length > 0 && <details className="snapshot-signing-form">
                <summary>{assignmentText("history")}</summary>
                <ol className="discussion-history">
                  {assignmentHistory.map(entry => <li key={entry.id}>
                    {entry.assignee === null ? assignmentText("cleared") : assignmentText("assigned", { name: entry.assignee })}
                    {" · "}{entry.author} ·{" "}
                    <time dateTime={entry.recordedAt.toISOString()}>{entryDate.format(entry.recordedAt)} UTC</time>
                  </li>)}
                </ol>
              </details>}
              {canDecide && assignees && <FindingAssignmentForm key={currentAssignment?.id ?? finding.id}
                assignees={assignees} assigneeId={currentAssignment?.assigneeId ?? null} labels={assignmentLabels}
                action={saveFindingAssignment.bind(null, organisationId, projectId, contractId, snapshot.id, finding.id,
                  randomUUID(), currentAssignment?.id ?? null, rulesVersion)} />}
              {current && <ReviewDecision entry={current} />}
              {previousDecision && <details className="snapshot-signing-form">
                <summary>Earlier decision on unchanged evidence</summary>
                <p>{integrityDecisionOutcomes[previousDecision.outcome]} · {previousDecision.author} ·{" "}
                  <Link href={previousDecision.href}>Revision {previousDecision.revision}</Link></p>
                <p className="clause-note-body">{previousDecision.reason}</p>
              </details>}
              {earlier.length > 0 && <details className="snapshot-signing-form">
                <summary>Earlier decisions</summary>
                <ol className="discussion-history">
                  {earlier.map(entry => <li key={entry.id}><ReviewDecision entry={entry} /></li>)}
                </ol>
              </details>}
              {canDecide && <FindingDecisionForm key={current?.id ?? finding.id} hasDecision={Boolean(current)}
                action={saveFindingDecision.bind(null, organisationId, projectId, contractId, snapshot.id, finding.id,
                  randomUUID(), current?.id ?? null, rulesVersion)} />}
            </div>
            <Link href={contractLink(contractHref, { revision: snapshot.revision, clause: finding.clause })}
              aria-label={finding.clause ? `Open ${finding.heading} in revision ${snapshot.revision}` :
                `Open revision ${snapshot.revision} for missing section ${finding.heading}`}>
              {finding.clause ? "Open clause" : "Open revision"}
            </Link>
          </li>
        })}
      </ul> : <p className="projects-empty">{findings.length
        ? "No findings match these filters."
        : integrityCleanResult(rulesVersion)}</p>}
    </section>
  </IdentityShell>
}
