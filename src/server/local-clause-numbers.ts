// SPDX-License-Identifier: AGPL-3.0-only
import { chatClauseLimit } from "../lib/chat-clauses.ts"

// Keep malformed numbers distinct from a question without an explicit target.
export function numberedSubject(question: string) {
  const prefix = /(?<![\p{L}\p{N}])(?:clauses?|пункт(?:а|е|у|ы|ов|ом|ах|ам|ами)?)\s*(?::\s*)?(?=[\d§#№]|[.+-]\d)|(?=[§#№])/iu.exec(question)
  if (prefix) return question.slice(prefix.index + prefix[0].length)
}

export function clauseNumberList(subject: string) {
  const parts = subject.split(/, ?(?:(?:and|и) )?| (?:and|и) /u)
  if (parts.length > chatClauseLimit) return "clarify"
  const numbers = new Set<string>()
  for (const part of parts) {
    const number = /^(?:(?:clauses?|пункт(?:а|е|у|ы|ов|ом|ах|ам|ами)?) ?)?(?:[§#№] ?)?(\d+(?:\.\d+)*)$/u.exec(part)?.[1]
    if (!number || number.length > 120) return "clarify"
    numbers.add(number)
  }
  return [...numbers]
}
