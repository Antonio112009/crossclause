// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState, useId, useState } from "react"
import { ArrowDown } from "lucide-react"
import { Button } from "@/components/ui/button"
import { noteLength } from "@/lib/clause-notes"
import type { ClauseId, OrderedDraft } from "@/lib/contract"
import { contractLink } from "@/lib/contract-links"
import { draftingDecisionLabels, draftingQuestions, type DraftingDecision, type DraftingGuidance } from "@/lib/drafting-questions"

type Question = ReturnType<typeof draftingQuestions>[number]
type DecisionAction = NonNullable<DraftingGuidance["actions"]>[string]
const decisionTime = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" })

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

function QuestionCard({ question, decision, action, revision, contractHref, goToClause }: {
  question: Question
  decision?: DraftingDecision
  action?: DecisionAction
  revision: number
  contractHref: string
  goToClause: (clause: ClauseId) => void
}) {
  const { target } = question
  return <div className="drafting-question">
    <p>{question.text}</p>
    <p className="drafting-question-reason">{question.reason}</p>
    {target && <Button variant="ghost" size="sm" onClick={() => goToClause(target)}>
      <ArrowDown aria-hidden="true" /> Go to {question.clause}
    </Button>}
    {decision && <div className="drafting-decision">
      <p><strong>{draftingDecisionLabels[decision.state]}</strong> · {decision.author}</p>
      <time dateTime={decision.recordedAt}>{decisionTime.format(new Date(decision.recordedAt))} UTC</time>
      {decision.body && <p className="clause-note-body">{decision.body}</p>}
      <a className="stored-project-link" href={contractLink(contractHref, {
        revision: decision.revision, clause: decision.clause ?? undefined,
      })}>Open recorded revision {decision.revision}</a>
    </div>}
    {action && <DecisionForm key={decision?.id ?? question.id} action={action} decision={decision} revision={revision} />}
  </div>
}

export function DraftingQuestions({ guidance, draft, active, hidden, goToClause, contractHref, revision }: {
  guidance: DraftingGuidance
  draft: OrderedDraft
  active: ClauseId
  hidden: boolean
  contractHref: string
  revision: number
  goToClause: (clause: ClauseId) => void
}) {
  const [expanded, setExpanded] = useState(true)
  const ranked = draftingQuestions(guidance.questions, draft, active)
  const decisions = new Map(guidance.decisions.map(decision => [decision.question, decision]))
  const open = ranked.filter(question => !decisions.has(question.id) || decisions.get(question.id)?.state === "reopened")
  const stored = ranked.filter(question => decisions.has(question.id) && decisions.get(question.id)?.state !== "reopened")
  const [first, ...others] = open
  const card = (question: Question) => <QuestionCard key={question.id} question={question} decision={decisions.get(question.id)}
    action={guidance.actions?.[question.id]} revision={revision} contractHref={contractHref} goToClause={goToClause} />
  if (!ranked.length) return null
  return <details className="drafting-questions" hidden={hidden} open={expanded}
    onToggle={event => setExpanded(event.currentTarget.open)}>
    <summary>Drafting questions</summary>
    {first ? card(first) : <p className="projects-empty">Every question has a recorded decision.</p>}
    {!guidance.actions && <p className="projects-empty">Decision storage is unavailable. Reopen this draft to retry.</p>}
    {others.length > 0 && <details className="drafting-questions-more">
      <summary>Other questions ({others.length})</summary>
      <ul>{others.map(question => <li key={question.id}>{card(question)}</li>)}</ul>
    </details>}
    {stored.length > 0 && <details className="drafting-questions-more">
      <summary>Saved decisions ({stored.length})</summary>
      <ul>{stored.map(question => <li key={question.id}>{card(question)}</li>)}</ul>
    </details>}
  </details>
}
