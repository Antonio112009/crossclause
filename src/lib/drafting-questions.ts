// SPDX-License-Identifier: AGPL-3.0-only
import { targetTitle, type ClauseId, type OrderedDraft } from "./contract.ts"
import type { StarterQuestion } from "./starter-templates.ts"

export function draftingQuestions(questions: readonly StarterQuestion[], draft: OrderedDraft, active: ClauseId) {
  const ranked = questions.map(question => {
    const matches = draft.order.filter(clause => targetTitle(clause, draft.clauses) === question.clause)
    return { ...question, target: matches.length === 1 ? matches[0] : undefined }
  })
  const first = ranked.find(question => question.target === active)
  return first ? [first, ...ranked.filter(question => question !== first)] : ranked
}
