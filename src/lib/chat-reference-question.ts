// SPDX-License-Identifier: AGPL-3.0-only
import type { ModelQuestion } from "./model-chat.ts"

// Only match a complete, unresolved question. A deadline, quotation or named
// clause in the request itself can give the author enough context.
export function referenceQuestion(question: string) {
  const text = question.trim().toLowerCase().replace(/\s+/gu, " ").replace(/[?!.…]+$/u, "").trimEnd()
    .replace(/^(?:please|can you|could you|пожалуйста)[, ]+/u, "")
  if (/^(?:can|could|should) (?:we|i) (?:promise|guarantee|commit to) (?:this|that|it)$/u.test(text) ||
    /^(?:можем(?: ли)?(?: мы)?|мы можем|могу(?: ли)?(?: я)?|я могу|можно(?: ли)?(?: нам| мне)?)(?: это)? (?:пообещать|обещать|гарантировать)(?: это)?$/u.test(text)) {
    return "commitment"
  }
  if (/^(?:what|how) about (?:this|that|these|those)(?: clauses?| passages?| terms?| quotes?)?$/u.test(text) ||
    /^(?:show|check|compare|review|explain|read|quote) (?:this|these|that|those|it|them)(?: clauses?| passages?| terms?| quotes?)?$/u.test(text) ||
    /^(?:а )?что насч[её]т (?:этого(?: пункта| условия| фрагмента)?|этой цитаты|этих (?:пунктов|условий|цитат))$/u.test(text) ||
    /^(?:а )?что (?:об этом(?: пункте| условии)?|с этим(?: пунктом| условием)?)$/u.test(text) ||
    /^(?:проверь(?:те)?|сравни(?:те)?|объясни(?:те)?|покажи(?:те)?|прочитай(?:те)?) (?:это|их|этот пункт|эти пункты|это условие|эти условия|эту цитату|эти цитаты)$/u.test(text)) {
    return "reference"
  }
}

export function missingModelSubject({ field, purpose, question }: Pick<ModelQuestion, "field" | "purpose" | "question">) {
  return field === "question" && purpose !== "translation" ? referenceQuestion(question) : undefined
}
