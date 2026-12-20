// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { clauseOutline } from "@/lib/clause-hierarchy"
import { useActionState, useEffect, useId, useRef, useState, type FormEvent } from "react"
import type { Editor } from "@tiptap/react"
import { useTranslations } from "next-intl"
import { useRouter } from "next/navigation"
import { ArrowDown, X } from "lucide-react"
import { DraftingScheduleLinks, DraftingScheduleSources } from "@/components/drafting-schedule-sources"
import { Button, buttonVariants } from "@/components/ui/button"
import { noteLength } from "@/lib/clause-notes"
import { appendDraftingWording, clauseStart, references, targetClause, targetLabel, targetTitle, type ClauseId, type OrderedDraft, type Target } from "@/lib/contract"
import { contractLink } from "@/lib/contract-links"
import {
  conditionalDraftingQuestions, draftingDecisionLabels, draftingQuestionCopy, draftingQuestions, inspectionPeriodQuestion,
  projectTemplateDraftingQuestions, schedulePrecedenceQuestion,
  type DraftingDecision, type DraftingGuidance, type DraftingScheduleEvidence,
} from "@/lib/drafting-questions"

type Question = ReturnType<typeof draftingQuestions>[number]
type DecisionAction = NonNullable<DraftingGuidance["actions"]>[string]
const decisionTime = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" })
const levels = ["Silent", "Essential", "Balanced", "Thorough", "Deep Review"] as const
type Level = typeof levels[number]

function questionLevel(value: string | null): Level {
  return levels.find(level => level === value) ?? "Balanced"
}


function DecisionForm({ action, decision, revision }: {
  action: DecisionAction
  decision?: DraftingDecision
  revision: number
}) {
  const [message, submit, pending] = useActionState(action, null)
  const [body, setBody] = useState(decision?.body ?? "")
  const field = useId()
  return <details className="drafting-decision-form">
    <summary>{decision && decision.state !== "reopened" ? "Update decision" : "Record a decision"}</summary>
    <form action={submit}>
      <fieldset disabled={pending}>
        <input type="hidden" name="replaces" value={decision?.id ?? ""} />
        <input type="hidden" name="revision" value={revision} />
        <label htmlFor={field}>Answer or reason</label>
        <textarea id={field} name="body" maxLength={noteLength} value={body}
          onChange={event => setBody(event.target.value)} rows={3} />
        <div className="drafting-decision-actions">
          <Button size="sm" type="submit" name="state" value="answered">Save answer</Button>
          <Button size="sm" variant="outline" type="submit" name="state" value="deferred">Defer</Button>
          <Button size="sm" variant="outline" type="submit" name="state" value="inapplicable">Mark inapplicable</Button>
          {decision && decision.state !== "reopened" &&
            <Button size="sm" variant="ghost" type="submit" name="state" value="reopened">Reopen question</Button>}
        </div>
      </fieldset>
      {message && <p className="identity-error" role="alert">{message}</p>}
    </form>
  </details>
}

function DraftingAnswerWording({ editor, target, heading, decision }: {
  editor: Editor
  target: ClauseId
  heading: string
  decision: DraftingDecision
}) {
  const t = useTranslations("draftingDecisions")
  const dialog = useRef<HTMLDialogElement>(null)
  const title = useId()
  const field = useId()
  const [preview, setPreview] = useState<{ decisionId: string; clause: Editor["state"]["doc"]; body: string }>()
  const [error, setError] = useState<"invalidWording" | "wordingChanged">()

  function open() {
    const start = clauseStart(editor.state.doc, target)
    if (start === undefined || !decision.body) return
    const clause = editor.state.doc.resolve(start).node(1)
    if (clause.attrs.id !== target) return
    setPreview({ decisionId: decision.id, clause, body: decision.body })
    setError(undefined)
    dialog.current?.showModal()
  }

  function insert(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!preview) return
    const wording = new FormData(event.currentTarget).get("wording")
    const result = preview.decisionId === decision.id && preview.clause.attrs.id === target
      ? appendDraftingWording(editor, preview.clause, wording) : "changed"
    if (result !== "inserted") {
      setError(result === "invalid" ? "invalidWording" : "wordingChanged")
      return
    }
    dialog.current?.close()
    editor.view.focus()
  }

  return <>
    <Button size="sm" variant="outline" type="button" aria-haspopup="dialog" onClick={open}>
      {t("previewWording")}
    </Button>
    <dialog ref={dialog} className="snapshot-dialog" aria-labelledby={title} onClose={() => setPreview(undefined)}
      onKeyDown={event => { if (event.key === "Escape") event.stopPropagation() }}>
      <header className="snapshot-header">
        <h2 id={title}>{t("previewWording")}</h2>
        <Button size="icon-sm" variant="ghost" type="button" aria-label={t("cancelWording")}
          onClick={() => dialog.current?.close()}><X /></Button>
      </header>
      {preview && <form className="snapshot-body identity-form" onSubmit={insert}>
        <p>{t("wordingDestination", { heading })}</p>
        <div className="identity-input">
          <label htmlFor={field}>{t("wording")}</label>
          <textarea id={field} name="wording" rows={5} autoFocus maxLength={noteLength} required defaultValue={preview.body} />
        </div>
        {error && <p className="identity-error" role="alert">{t(error)}</p>}
        <Button type="submit">{t("insertWording")}</Button>
      </form>}
    </dialog>
  </>
}

function QuestionCard({ question, draft, decision, action, revision, contractHref, goToClause, inspect, hidden, past, editor, scheduleEvidence, refreshSchedules }: {
  question: Question
  editor: Editor | null
  draft: OrderedDraft
  inspect: (target: Target, origin: HTMLElement) => void
  hidden?: boolean
  past?: boolean
  decision?: DraftingDecision
  action?: DecisionAction
  scheduleEvidence?: DraftingScheduleEvidence
  refreshSchedules: () => void
  revision: number
  contractHref: string
  goToClause: (clause: ClauseId) => void
}) {
  const t = useTranslations("draftingDecisions")
  const { target, deepReview } = question
  const questionText = draftingQuestionCopy(question, "text", t)
  const reason = draftingQuestionCopy(question, "reason", t)
  const pastReason = question.projectTemplateField ? t("templateInput.earlier")
    : question.paymentPreparation ? t("paymentPreparation.earlier")
    : question.roleSpecific ? "Recorded under an earlier drafting role." : "Recorded under an earlier payment timing."
  const followUpHref = action && target && !past && (!decision || decision.state === "reopened" ||
    decision.state === "deferred" || decision.needsReview)
    ? `${contractHref}/notes?${new URLSearchParams({ clause: target, question: question.id })}` : undefined
  const linked = target ? references(draft.clauses[target]).filter(reference => {
    const destination = targetClause(reference)
    return destination !== target && draft.order.includes(destination)
  }) : []
  return <div className="drafting-question" hidden={hidden}>
    <p>{questionText}</p>
    <p className="drafting-question-reason">{past ? pastReason : reason}</p>
    {target && !past && <Button variant="ghost" size="sm" onClick={() => goToClause(target)}>
      <ArrowDown aria-hidden="true" /> Go to {question.heading}
    </Button>}
    {followUpHref && <a className={buttonVariants({ variant: "outline", size: "sm" })} href={followUpHref}
      target="_blank" rel="noopener noreferrer">{t("prepareFollowUp")}</a>}
    {question.projectTemplateField && !past && <a className={buttonVariants({ variant: "outline", size: "sm" })}
      href={contractHref + "/settings#drafting-brief-title"} target="_blank" rel="noopener">
      {t("templateInput.openBrief")}
    </a>}
    {!past && linked.length > 0 && <ul aria-label="Linked passages to review">
      {linked.map(reference => <li key={reference}>
        <Button type="button" variant="ghost" size="sm" className="h-auto whitespace-normal text-left"
          onClick={event => inspect(reference, event.currentTarget)}>
          Inspect {targetLabel(reference, clauseOutline(draft))} · {targetTitle(reference, draft.clauses)}
        </Button>
      </li>)}
    </ul>}
    {!past && question.id === inspectionPeriodQuestion && <DraftingScheduleSources sources={scheduleEvidence?.inspectionSources} />}
    {!past && question.id === schedulePrecedenceQuestion && (scheduleEvidence
      ? scheduleEvidence.schedules.length > 0
        ? <DraftingScheduleLinks sources={scheduleEvidence.schedules} />
        : <p>{t("deepReview.noSources")}</p>
      : <Button type="button" size="sm" variant="outline" onClick={refreshSchedules}>{t("deepReview.refresh")}</Button>)}
    {decision?.needsReview && !past && <p className="drafting-question-reason">{t("inspectionPeriodChanged")}</p>}
    {decision && <div className="drafting-decision">
      <p><strong>{draftingDecisionLabels[decision.state]}</strong> · {decision.author}</p>
      <time dateTime={decision.recordedAt}>{decisionTime.format(new Date(decision.recordedAt))} UTC</time>
      {decision.body && <p className="clause-note-body">{decision.body}</p>}
      <div className="flex flex-wrap gap-x-3">
        <a className="stored-project-link" href={contractLink(contractHref, {
          revision: decision.revision, clause: decision.clause ?? undefined,
        })}>Open recorded revision {decision.revision}</a>
        <a className="stored-project-link" href={contractHref + "/decisions?" + new URLSearchParams({ question: question.id })}
          target="_blank" rel="noopener" aria-label={t("history.questionLink", { question: questionText })}>
          {t("history.link")}
        </a>
      </div>
      {editor && action && target && !past && !decision.needsReview && decision.state === "answered" && decision.body &&
        <DraftingAnswerWording editor={editor} target={target} heading={question.heading} decision={decision} />}
    </div>}
    {action && <DecisionForm key={decision?.id ?? question.id} action={action} decision={decision} revision={revision} />}
  </div>
}

export function DraftingQuestions({ guidance, draft, active, hidden, goToClause, inspect, contractHref, revision, editor }: {
  editor: Editor | null
  guidance: DraftingGuidance
  draft: OrderedDraft
  active: ClauseId
  hidden: boolean
  contractHref: string
  revision: number
  goToClause: (clause: ClauseId) => void
  inspect: (target: Target, origin: HTMLElement) => void
}) {
  const t = useTranslations("draftingDecisions.interview")
  const questionText = useTranslations("draftingDecisions")
  const router = useRouter()
  const [interview, setInterview] = useState<{ anchor: ClauseId; scope: "draft" | "clause" } | null>(null)
  const interviewControl = useRef<HTMLButtonElement>(null)
  const levelControl = useRef<HTMLSelectElement>(null)
  const moveFocus = useRef(false)
  const [expanded, setExpanded] = useState(true)
  const [level, setLevel] = useState<Level>("Balanced")
  const [requested, setRequested] = useState(false)
  const [moreOpen, setMoreOpen] = useState(false)
  const levelField = useId()
  const showOpen = interview !== null || level !== "Silent" || requested

  useEffect(() => {
    try {
      setLevel(questionLevel(sessionStorage.getItem(guidance.preferenceKey)))
    } catch {
      setLevel("Balanced")
    }
  }, [guidance.preferenceKey])

  useEffect(() => {
    if (moveFocus.current) {
      moveFocus.current = false
      const control = interviewControl.current ?? levelControl.current
      control?.focus({ preventScroll: true })
    }
  }, [interview])

  function switchInterview(scope?: "draft" | "clause") {
    moveFocus.current = true
    setInterview(scope ? { anchor: active, scope } : null)
  }

  function changeLevel(value: string) {
    const next = questionLevel(value)
    setLevel(next)
    setRequested(false)
    try {
      sessionStorage.setItem(guidance.preferenceKey, next)
    } catch {
      // The control remains usable when browser storage is disabled.
    }
  }

  const ranked = draftingQuestions(guidance.questions, draft, interview?.anchor ?? active)
  const decisions = new Map(guidance.decisions.map(decision => [decision.question, decision]))
  const unanswered = ranked.filter(question => {
    if (question.deepReview && level !== "Deep Review") return false
    const decision = decisions.get(question.id)
    return !decision || decision.state === "reopened" || decision.needsReview
  })
  const open = unanswered.filter(question =>
    (interview?.scope !== "clause" || question.target === interview.anchor) &&
    (interview !== null || level !== "Essential" || question.material))
  const stored = ranked.filter(question => {
    const decision = decisions.get(question.id)
    if (question.deepReview && level !== "Deep Review") return Boolean(decision)
    return decision && decision.state !== "reopened" && (!decision.needsReview || !showOpen)
  })
  const past = draftingQuestions([...conditionalDraftingQuestions, ...projectTemplateDraftingQuestions].filter(question =>
    decisions.has(question.id) && !guidance.questions.some(current => current.id === question.id)), draft, active)
  const [first, ...others] = open
  const showAll = level === "Thorough" || level === "Deep Review"
  const card = (question: Question, { hidden, past }: { hidden?: boolean; past?: boolean } = {}) => (
    <QuestionCard key={question.id} question={question} draft={draft} hidden={hidden} inspect={inspect} past={past}
      decision={decisions.get(question.id)} action={guidance.actions?.[question.id]}
      scheduleEvidence={guidance.scheduleEvidence?.agreementRevision === revision ? guidance.scheduleEvidence : undefined}
      refreshSchedules={() => router.refresh()}
      revision={revision} contractHref={contractHref} goToClause={goToClause} editor={editor} />
  )
  if (!ranked.length && !past.length) return null
  return <details className="drafting-questions" hidden={hidden} open={expanded}
    onToggle={event => setExpanded(event.currentTarget.open)}>
    <summary>Drafting questions</summary>
    {interview ? <div className="drafting-question-settings">
      <Button ref={interviewControl} variant="outline" size="sm" type="button"
        onClick={() => switchInterview()}>{t("returnToList")}</Button>
      <p>{interview.scope === "clause" ? t("clauseScope", { title: targetTitle(interview.anchor, draft.clauses) }) : t("draftScope")}</p>
      <p role="status">{interview.scope === "clause" && !draft.order.includes(interview.anchor)
        ? t("clauseRemoved") : open.length ? t("remaining", { count: open.length }) : t("finished")}</p>
    </div> : <>
      <div className="drafting-question-settings">
        <label htmlFor={levelField}>Guidance level</label>
        <select ref={levelControl} id={levelField} value={level} onChange={event => changeLevel(event.currentTarget.value)}>
          {levels.map(value => <option key={value} value={value}>{value === "Deep Review" ? questionText("deepReview.label") : value}</option>)}
        </select>
      </div>
      {guidance.actions && unanswered.length > 0 && <div className="drafting-decision-actions">
        <Button ref={interviewControl} variant="outline" size="sm" type="button"
          onClick={() => switchInterview("draft")}>{t("startDraft")}</Button>
        {unanswered.some(question => question.target === active) && <Button variant="outline" size="sm" type="button"
          onClick={() => switchInterview("clause")}>{t("startClause")}</Button>}
      </div>}
    </>}
    {!interview && first && level === "Silent" && <Button variant="outline" size="sm" onClick={() => setRequested(!requested)}>
      {requested ? "Hide open questions" : "Show open questions"}
    </Button>}
    {first ? card(first, { hidden: !showOpen }) : !interview && <p className="projects-empty">
      {unanswered.length ? "No essential questions remain. Choose Balanced or Thorough to see other open questions." : "Every question has a recorded decision."}
    </p>}
    {!guidance.actions && <p className="projects-empty">Decision storage is unavailable. Reopen this draft to retry.</p>}
    {interview && others.length > 0 && <details className="drafting-questions-more">
      <summary>{t("upcoming", { count: others.length })}</summary>
      <ol>{others.map(question => <li key={question.id}>{
        draftingQuestionCopy(question, "text", questionText)
      }</li>)}</ol>
    </details>}
    {!interview && others.length > 0 && <details className="drafting-questions-more" hidden={!showOpen} open={showAll || moreOpen}
      onToggle={event => { if (!showAll) setMoreOpen(event.currentTarget.open) }}>
      <summary hidden={showAll}>Other questions ({others.length})</summary>
      <ul>{others.map(question => <li key={question.id}>{card(question)}</li>)}</ul>
    </details>}
    {stored.length + past.length > 0 && <details className="drafting-questions-more">
      <summary>Saved decisions ({stored.length + past.length})</summary>
      <ul>
        {stored.map(question => <li key={question.id}>{card(question)}</li>)}
        {past.map(question => <li key={question.id}>{card(question, { past: true })}</li>)}
      </ul>
    </details>}
  </details>
}
