// SPDX-License-Identifier: AGPL-3.0-only
import { randomUUID } from "node:crypto"
import Link from "next/link"
import { notFound } from "next/navigation"
import { NextIntlClientProvider, useFormatter, useTranslations } from "next-intl"
import { getFormatter, getMessages, getTranslations } from "next-intl/server"
import { ArrowLeft } from "lucide-react"
import { workspaceIdentity } from "@/app/_identity"
import { DraftingScheduleLinks, DraftingScheduleSources } from "@/components/drafting-schedule-sources"
import { IdentityUnavailable } from "@/components/identity-shell"
import { WorkspaceShell } from "@/app/workspace/_shell"
import { buttonVariants } from "@/components/ui/button"
import { contractLink } from "@/lib/contract-links"
import { draftingQuestionCopy, inspectionPeriodQuestion, schedulePrecedenceQuestion } from "@/lib/drafting-questions"
import {
  findingCategories, findingSeverities, integrityRulesVersion, integritySnapshotQuery,
  parseIntegrityRulesVersion, supportedIntegrityRulesVersions, type RepeatedClauseNumber,
} from "@/lib/draft-integrity"
import { listDiscussionColleagues, listNotesOnRemovedClauses } from "@/server/contract-notes"
import { readSnapshotDraftingQuestions } from "@/server/drafting-decisions"
import { listDraftingScheduleEvidence } from "@/server/drafting-schedule-sources"
import { integrityCheck, isPendingIntegrityRun, listIntegrityRuns, type IntegrityRun } from "@/server/integrity-runs"
import { readSnapshotIntegrity } from "@/server/snapshot-integrity"
import { validUuid } from "@/server/organisations"
import { integrityDecisionOutcomes, isIntegrityDecisionOutcome, type IntegrityDecision } from "@/lib/integrity-decisions"
import { FindingLabel } from "../finding-label"
import { changeIntegrityRun, saveFindingAssignment, saveFindingDecision } from "./actions"
import { IntegrityRunForm } from "./integrity-run-form"
import { IntegrityRunProgress } from "./integrity-run-progress"
import { FindingDecisionForm } from "./finding-decision-form"
import { FindingAssignmentForm } from "./finding-assignment-form"

const responsibilityFilters = ["mine", "assigned", "unassigned"] as const

const savedChecks = ["clauses", "starter"] as const

type SavedCheck = typeof savedChecks[number]

function savedCheckOutcome(run: IntegrityRun, check: SavedCheck) {
  if (!(run.checks & integrityCheck[check])) return "outcomes.notSelected"
  if (run.status !== "completed") return `progress.${run.status}`
  if (check === "clauses") return typeof run.result?.checkedClauses === "number" ? "outcomes.completed" : "outcomes.unavailable"
  if (run.result?.starter === "checked") return "outcomes.completed"
  return run.result?.starterGap ? `outcomes.${run.result.starterGap}` : "outcomes.starterUnavailable"
}

function RepeatedNumberEvidence({ numbering, href, revision }: { numbering: RepeatedClauseNumber; href: string; revision: number }) {
  const t = useTranslations("draftCheck")
  return <div>
    <p>{t("relatedHeadings", { number: numbering.number })}</p>
    <ul className="list-disc ps-5">{numbering.others.map(item => <li key={item.clause}>
      <Link href={contractLink(href, { revision, clause: item.clause })}>{item.heading}</Link>
    </li>)}</ul>
  </div>
}

function SavedScheduleChecks({ run, contractHref }: { run: IntegrityRun; contractHref: string }) {
  const t = useTranslations("integrityRuns")
  if (!run.scheduleInputs.length) return null
  const results = new Map(run.result?.schedules?.map(item => [item.linkId, item]))
  const rulesVersion = parseIntegrityRulesVersion(run.rulesVersion)
  const project = contractHref.slice(0, contractHref.lastIndexOf("/contracts/"))
  return <section className="space-y-2" aria-label={t("schedules.results")}>
    <strong>{t("schedules.selected")}</strong>
    <ul className="discussion-history">
      {run.scheduleInputs.map(schedule => {
        const input = schedule.contractId && schedule.revision !== null
          ? { href: project + "/contracts/" + schedule.contractId, revision: schedule.revision } : null
        const result = results.get(schedule.linkId)
        const outcome = run.status !== "completed" ? `progress.${run.status}`
          : result?.status === "completed" ? "outcomes.completed"
            : result?.status === "failed" ? "schedules.failed" : "schedules.unavailable"
        return <li key={schedule.linkId} className="space-y-1">
          {input ? <Link href={contractLink(input.href, { revision: input.revision })}>
            {schedule.title} · {schedule.name} · {t("revision", { revision: input.revision })}
          </Link> : <strong>{t("schedules.linkUnavailable")}</strong>}
          <p>{t(outcome)}</p>
          {input && result?.status === "completed" && <>
            <p>{t("clausesChecked", { count: result.checkedClauses })}</p>
            <p>{t("findings", { count: result.findingCount })}</p>
            {result.findingCount > result.findings.length && <p>
              {t("schedules.showingFirst", { count: result.findings.length })} {schedule.snapshotId && rulesVersion &&
                <Link href={input.href + "/checks?" + integritySnapshotQuery(schedule.snapshotId, rulesVersion)}>{t("schedules.openReport")}</Link>}
            </p>}
            {result.findings.length > 0 && <ul className="discussion-history">
              {result.findings.map(finding => <li key={finding.id}>
                <Link href={contractLink(input.href, { revision: input.revision, clause: finding.clause })}>
                  <FindingLabel finding={finding} /> · {finding.heading}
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
  const t = useTranslations("integrityFindings.outcomes")
  const format = useFormatter()
  return <>
    <p><strong>{t(entry.outcome)}</strong> · {entry.author} ·{" "}
      <time dateTime={entry.recordedAt.toISOString()}>{format.dateTime(entry.recordedAt, { dateStyle: "medium", timeStyle: "short" })} UTC</time></p>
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
  const [t, runText, findingCopy, checkText, briefText, reasonText, catalogue, format, messages] = await Promise.all([
    getTranslations("integrityReport"), getTranslations("integrityRuns"), getTranslations("integrityFindings"),
    getTranslations("draftCheck"), getTranslations("draftingBrief"), getTranslations("editorInspector.noteReasons"),
    getTranslations("questionCatalogue"), getFormatter(), getMessages(),
  ])
  const { integrityRuns, integrityFindings: { decision: decisionForm, outcomes } } = messages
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

  return <WorkspaceShell organisationId={organisationId} projectId={projectId}><NextIntlClientProvider
    messages={{ integrityRuns, integrityFindings: { decision: decisionForm, outcomes } }}>
    <Link href={`${contractHref}/versions#snapshot-${snapshot.id}`} className="workspace-back">
      <ArrowLeft size={16} aria-hidden="true" /> {questionText("history.back")}
    </Link>
    <header className="workspace-intro">
      <h1>{checkText("title")}</h1>
      <p>{title} · {snapshot.name} · {checkText("revision", { revision: snapshot.revision, version: rulesVersion })}</p>
      {supportedIntegrityRulesVersions.filter(version => version !== rulesVersion).map(version =>
        <Link key={version} href={contractHref + "/checks?" + integritySnapshotQuery(snapshot.id, version)}
          className="block w-fit underline">{t("openRules", { version })}</Link>)}
      {canExport && <a href={contractHref + "/checks/report?" + integritySnapshotQuery(snapshot.id, rulesVersion)} download
        className={buttonVariants({ variant: "outline", className: "mt-3" })}>{t("download")}</a>}
    </header>
    <section className="workspace-projects" aria-labelledby="integrity-scope-title">
      <h2 id="integrity-scope-title">{checkText("scope")}</h2>
      <p>{checkText("law")} · {governingLaw ?? checkText("lawPending")}</p>
      <p>{checkText("execution")} · {reviewScope.execution ?? checkText("datePending")}</p>
      <p>{checkText("assessment")} · {reviewScope.assessment ?? checkText("datePending")}</p>
      <p>{t("structureOnly")}</p>
      <p className="projects-empty">{checkText(`nextSteps.${reviewScope.nextStep}`, { dates: checkText(`dateLabels.${reviewScope.datesNeeded}`) })}</p>
    </section>
    <section className="workspace-projects" aria-labelledby="integrity-coverage-title">
      <h2 id="integrity-coverage-title">{t("coverage")}</h2>
      <p>{t(`checked.v${rulesVersion}`, { count: coveredClauses })}</p>
      <details className="space-y-2">
        <summary id="section-coverage-label">{t("bySection")}</summary>
        <ul className="list-disc ps-5" aria-labelledby="section-coverage-label">
          {sectionCoverage.map(section => <li key={section.clause}>
            <Link className="underline" href={contractLink(contractHref, { revision: snapshot.revision, clause: section.clause })}>
              {section.heading}
            </Link>
            {" · "}{t("section", { clauses: section.clauseCount, findings: section.findingCount })}
          </li>)}
        </ul>
      </details>
      {starter ? <p>{t("starter", { title: starter.title, version: starter.version })}</p> :
        <p>{t("starterUnavailable")}</p>}
      <p className="projects-empty">{t("gaps")}</p>
      {templateInputs ? <>
        <h3>{t("inputs.title")}</h3>
        <p>{outlineText("version", { name: templateInputs.name, version: templateInputs.version })}</p>
        <p className="projects-empty">{t("inputs.help", { revision: snapshot.revision })}</p>
        {templateInputs.fields.length ? <dl>
          {templateInputs.fields.map(field => <div key={field.name} className="flex flex-wrap gap-x-2">
            <dt>{briefText(`fields.${field.name}`)}</dt><dd className="font-medium">{briefText(`statuses.${field.state}`)}</dd>
          </div>)}
        </dl> : <p>{t("inputs.empty")}</p>}
      </> : templateInputs === undefined && <p role="status">{t("inputs.unavailable")}</p>}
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
      <h3>{t("schedules.title")}</h3>
      <p>{t(`schedules.${scheduleCoverage.state}`)}</p>
      {scheduleCoverage.schedules.length > 0 && <ul className="list-disc ps-5">
        {scheduleCoverage.schedules.map(schedule => <li key={`${schedule.contractId}:${schedule.snapshotId}`}>
          <Link href={schedule.href}>{schedule.title} · {schedule.name} · {t("revision", { revision: schedule.revision })}</Link>
        </li>)}
      </ul>}
    </section>
    {questions !== undefined && <section className="workspace-projects" aria-labelledby="review-questions-title">
      <h2 id="review-questions-title">{questionText("review.title")}</h2>
      {questions === null ? <p role="status">{questionText("review.unavailable")}</p>
        : questions.outstanding.length ? <ul className="organisation-list">
          {questions.outstanding.map(question => <li key={question.id} className="version-row">
            <div className="organisation-title">
              <strong>{draftingQuestionCopy(question, "text", questionText, catalogue)}</strong>
              <span>{questionText(question.status === "needsReview" ? "needsReview" : `review.${question.status}`)} · {question.projectTemplateField ? briefText(`fields.${question.projectTemplateField}`) : question.heading}</span>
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
      <h2 id="removed-review-notes-title">{t("notes.title")}</h2>
      {removedNotes === null ? <p role="status">{t("notes.unavailable")}</p> :
        <ul className="organisation-list">
          {removedNotes.map(note => <li key={note.id} className="version-row">
            <div className="organisation-title">
              <strong>{reasonText(note.reason)}</strong>
              <span>{note.author} · {t("revision", { revision: note.revision })}</span>
            </div>
            <div className="version-actions">
              <Link href={`${contractHref}/notes#note-${note.id}`}>{t("notes.open")}</Link>
              <Link href={contractLink(contractHref, { revision: note.revision, clause: note.clause,
                note: note.hasSelection ? note.id : undefined })}>{t("notes.original")}</Link>
            </div>
          </li>)}
        </ul>}
    </section>}
    <section className="workspace-projects" aria-labelledby="integrity-runs-title">
      <h2 id="integrity-runs-title">{runText("title")}</h2>
      <p>{runText("help")}</p>
      {canRun && rulesVersion !== integrityRulesVersion && <p>{runText("newRules", { version: integrityRulesVersion })}</p>}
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
          <button type="submit" className={buttonVariants({ variant: "outline" })}>{runText("refresh")}</button>
        </form>
        <ol className="organisation-list">
          {runs.map(run => <li key={run.id} id={`check-run-${run.id}`} className="version-row">
            <div className="organisation-title">
              <strong className="capitalize" role="status">{runText(`statuses.${run.status}`)}</strong>
              <p>{runText("versions", {
                revision: run.revision, rules: run.rulesVersion, executor: run.executorVersion, parameters: run.parametersVersion,
              })} ·{" "}
                <time dateTime={run.requestedAt.toISOString()}>{format.dateTime(run.requestedAt, { dateStyle: "medium", timeStyle: "short" })} UTC</time></p>
              <dl className="space-y-1">
                {savedChecks.map(check => <div key={check} className="flex flex-wrap gap-x-2">
                  <dt>{runText(`checks.${check}`)}</dt><dd>{runText(savedCheckOutcome(run, check))}</dd>
                </div>)}
              </dl>
              {run.retryOf && <p>{runIds.has(run.retryOf)
                ? <Link href={`#check-run-${run.retryOf}`}>{runText(run.retryOfSchedules ? "retryOf.schedules" : "retryOf.run")}</Link>
                : runText(run.retryOfSchedules ? "retryOf.schedules" : "retryOf.previous")}</p>}
              <SavedScheduleChecks run={run} contractHref={contractHref} />
              {run.result && <details>
                <summary>{runText("findings", { count: run.result.findings.length })}</summary>
                {run.result.checkedClauses !== null && <p>{runText("clausesChecked", { count: run.result.checkedClauses })}</p>}
                {run.result.findings.length > 0 && <ul className="discussion-history">
                  {run.result.findings.map(finding => <li key={finding.id}>
                    <Link href={contractLink(contractHref, { revision: run.revision, clause: finding.clause })}>
                      <FindingLabel finding={finding} /> · {finding.heading}
                    </Link>
                    {finding.kind === "unfilled-field" && <p>{finding.fields.join(", ")}</p>}
                    {finding.kind === "repeated-number" && <RepeatedNumberEvidence numbering={finding.numbering} href={contractHref} revision={run.revision} />}
                    <p>{findingCopy(`${finding.kind}.consequence`)}</p>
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
      <h2 id="integrity-findings-title">{findingCopy("title")}</h2>
      {findings.length > 0 && <form method="get" className="integrity-filters">
        <input type="hidden" name="snapshot" value={snapshot.id} />
        {rulesVersion !== integrityRulesVersion && <input type="hidden" name="rules" value={rulesVersion} />}
        <div className="identity-input">
          <label htmlFor="integrity-type">{findingCopy("filters.type")}</label>
          <select id="integrity-type" name="type" defaultValue={type ?? ""}>
            <option value="">{findingCopy("filters.allTypes")}</option>
            {Object.keys(findingCategories).filter(id => (id !== "unfilled-field" || rulesVersion >= 3) && (id !== "repeated-number" || rulesVersion >= 4))
              .map(id => <option key={id} value={id}>{findingCopy(`${id}.category`)}</option>)}
          </select>
        </div>
        <div className="identity-input">
          <label htmlFor="integrity-severity">{findingCopy("filters.severity")}</label>
          <select id="integrity-severity" name="severity" defaultValue={severity ?? ""}>
            <option value="">{findingCopy("filters.allSeverities")}</option>
            {Object.keys(findingSeverities).map(id => <option key={id} value={id}>{findingCopy(`severity.${id}`)}</option>)}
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
        <button type="submit" className={buttonVariants({ variant: "outline" })}>{findingCopy("filters.submit")}</button>
      </form>}
      {colleagues === null && <p role="status">{assignmentText("directoryUnavailable")}</p>}
      {visible.length ? <ul className="organisation-list">
        {visible.map(finding => {
          const [current, ...earlier] = decisions.get(finding.id) ?? []
          const previousDecision = previousByFinding.get(finding.id)
          const assignmentHistory = assignments.get(finding.id) ?? []
          const currentAssignment = assignmentHistory[0]
          return <li key={finding.id} id={"finding-" + finding.id} className="version-row">
            <div className="organisation-title">
              <strong><FindingLabel finding={finding} /></strong>
              <span>{finding.heading}</span>
              <span className="integrity-finding-severity">{findingCopy(`severity.${finding.severity}`)}</span>
              {finding.kind === "broken-reference" && <section aria-label={findingCopy("passages")} className="space-y-2">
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
              <p>{findingCopy(`${finding.kind}.consequence`)}</p>
              <p>{findingCopy(`${finding.kind}.next`)}</p>
              <details className="snapshot-signing-form">
                <summary>{findingCopy("evidence.title")}</summary>
                <dl className="space-y-2 py-2 text-sm">
                  <div><dt className="font-medium">{findingCopy("evidence.checked")}</dt><dd>{findingCopy(`${finding.kind}.checked`)}</dd></div>
                  <div><dt className="font-medium">{findingCopy("evidence.established")}</dt><dd>{findingCopy(`${finding.kind}.established`)}</dd></div>
                  <div><dt className="font-medium">{findingCopy("evidence.reviewer")}</dt><dd>{findingCopy(`${finding.kind}.reviewer`)}</dd></div>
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
                    <time dateTime={entry.recordedAt.toISOString()}>{format.dateTime(entry.recordedAt, { dateStyle: "medium", timeStyle: "short" })} UTC</time>
                  </li>)}
                </ol>
              </details>}
              {canDecide && assignees && <FindingAssignmentForm key={currentAssignment?.id ?? finding.id}
                assignees={assignees} assigneeId={currentAssignment?.assigneeId ?? null} labels={assignmentLabels}
                action={saveFindingAssignment.bind(null, organisationId, projectId, contractId, snapshot.id, finding.id,
                  randomUUID(), currentAssignment?.id ?? null, rulesVersion)} />}
              {current && <ReviewDecision entry={current} />}
              {previousDecision && <details className="snapshot-signing-form">
                <summary>{findingCopy("earlierUnchanged")}</summary>
                <p>{findingCopy(`outcomes.${previousDecision.outcome}`)} · {previousDecision.author} ·{" "}
                  <Link href={previousDecision.href}>{t("revision", { revision: previousDecision.revision })}</Link></p>
                <p className="clause-note-body">{previousDecision.reason}</p>
              </details>}
              {earlier.length > 0 && <details className="snapshot-signing-form">
                <summary>{findingCopy("earlier")}</summary>
                <ol className="discussion-history">
                  {earlier.map(entry => <li key={entry.id}><ReviewDecision entry={entry} /></li>)}
                </ol>
              </details>}
              {canDecide && <FindingDecisionForm key={current?.id ?? finding.id} hasDecision={Boolean(current)}
                action={saveFindingDecision.bind(null, organisationId, projectId, contractId, snapshot.id, finding.id,
                  randomUUID(), current?.id ?? null, rulesVersion)} />}
            </div>
            <Link href={contractLink(contractHref, { revision: snapshot.revision, clause: finding.clause })}
              aria-label={finding.clause ? checkText("findingLink", { heading: finding.heading, revision: snapshot.revision }) :
                findingCopy("missingLink", { heading: finding.heading, revision: snapshot.revision })}>
              {checkText(finding.clause ? "openClause" : "openRevision")}
            </Link>
          </li>
        })}
      </ul> : <p className="projects-empty">{findings.length
        ? findingCopy("noMatches")
        : t(`clean.v${rulesVersion}`)}</p>}
    </section>
  </NextIntlClientProvider></WorkspaceShell>
}
