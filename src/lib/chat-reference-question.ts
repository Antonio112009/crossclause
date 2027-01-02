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
  if (/^(?:(?:what|how) about|show|check|compare|review|explain|read|quote) (?:it|them|(?:this|that|these|those)(?: (?:ones?|clauses?|passages?|terms?|quotes?|fragments?|sentences?|excerpts?))?)$/u.test(text) ||
    /^(?:а )?что насч[её]т (?:этого(?: пункта| условия| фрагмента| предложения)?|этой цитаты|этих (?:пунктов|условий|цитат|фрагментов|предложений))$/u.test(text) ||
    /^(?:а )?что об (?:этом(?: пункте| условии| фрагменте| предложении)?|этой цитате|этих (?:пунктах|условиях|цитатах|фрагментах|предложениях))$/u.test(text) ||
    /^(?:а )?что с (?:этим(?: пунктом| условием| фрагментом| предложением)?|этой цитатой|этими (?:пунктами|условиями|цитатами|фрагментами|предложениями))$/u.test(text) ||
    /^(?:проверь|сравни|объясни|покажи|прочитай)(?:те)? (?:это|их|этот (?:пункт|фрагмент)|это (?:условие|предложение)|эту цитату|эти (?:пункты|условия|цитаты|фрагменты|предложения))$/u.test(text)) {
    return "reference"
  }
}

export function missingModelSubject({ field, purpose, question }: Pick<ModelQuestion, "field" | "purpose" | "question">) {
  return field === "question" && purpose !== "translation" ? referenceQuestion(question) : undefined
}
