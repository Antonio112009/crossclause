// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useState } from "react"
import { ArrowDown } from "lucide-react"
import { Button } from "@/components/ui/button"
import type { ClauseId, OrderedDraft } from "@/lib/contract"
import { draftingQuestions } from "@/lib/drafting-questions"
import type { StarterQuestion } from "@/lib/starter-templates"

type Question = ReturnType<typeof draftingQuestions>[number]

function QuestionCard({ question, goToClause }: { question: Question; goToClause: (clause: ClauseId) => void }) {
  const { target } = question
  return <div className="drafting-question">
    <p>{question.text}</p>
    <p className="drafting-question-reason">{question.reason}</p>
    {target && <Button variant="ghost" size="sm" onClick={() => goToClause(target)}>
      <ArrowDown aria-hidden="true" /> Go to {question.clause}
    </Button>}
  </div>
}

export function DraftingQuestions({ questions, draft, active, hidden, goToClause }: {
  questions: readonly StarterQuestion[]
  draft: OrderedDraft
  active: ClauseId
  hidden: boolean
  goToClause: (clause: ClauseId) => void
}) {
  const [expanded, setExpanded] = useState(true)
  const [first, ...others] = draftingQuestions(questions, draft, active)
  if (!first) return null
  return <details className="drafting-questions" hidden={hidden} open={expanded}
    onToggle={event => setExpanded(event.currentTarget.open)}>
    <summary>Drafting questions</summary>
    <QuestionCard question={first} goToClause={goToClause} />
    {others.length > 0 && <details className="drafting-questions-more">
      <summary>Other questions ({others.length})</summary>
      <ul>{others.map(question => <li key={question.id}><QuestionCard question={question} goToClause={goToClause} /></li>)}</ul>
    </details>}
  </details>
}
