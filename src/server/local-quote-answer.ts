// SPDX-License-Identifier: AGPL-3.0-only
import { diffClauseWording } from "../lib/clause-wording-diff.ts"
import { resolveChatQuotes, type ChatRange } from "../lib/chat-quotes.ts"
import { resolveChatClauses } from "../lib/chat-clauses.ts"
import type { ChatPassage } from "../lib/document-conversation.ts"
import type { ClauseId, OrderedDraft } from "../lib/contract.ts"
import { commitmentClarification, localStructuralAnswer } from "./local-structural-answer.ts"
import { clauseNumberList, numberedSubject } from "./local-clause-numbers.ts"

const comparison = /\b(?:compare|differences?|different|same|identical|match|changed)\b|сравн|отлич|разниц|совпада|одинаков|различаются/iu

function differences(before: string, after: string) {
  const changes = diffClauseWording(before, after)
  if (!changes) return []
  const rows: string[] = []
  let removed = "", added = ""
  function flush() {
    if (removed || added) rows.push((removed ? "«" + removed + "»" : "∅") + " → " + (added ? "«" + added + "»" : "∅"))
    removed = added = ""
  }
  for (const change of changes) {
    if (change.removed) removed += change.value
    else if (change.added) added += change.value
    else flush()
  }
  flush()
  return rows
}

export function localQuoteAnswer(draft: OrderedDraft, revision: number, question: string, ranges: ChatRange[]) {
  const resolved = resolveChatQuotes(draft, revision, ranges)
  return resolved && describeWording(question, resolved.quotes, resolved.passages, false)
}

export function localClauseAnswer(draft: OrderedDraft, revision: number, question: string, clauses: ClauseId[]) {
  const resolved = resolveChatClauses(draft, revision, clauses)
  if (!resolved) return null
  if (!comparison.test(question)) {
    const checked = localStructuralAnswer(draft, revision, question, resolved.passages)
    if (checked) return checked
  }
  return describeWording(question, resolved.wording, resolved.passages, true)
}

function numbersMatch(question: string, sources: { clause: string }[]) {
  const subject = numberedSubject(question.toLowerCase().replace(/\s+/gu, " ").replace(/[.?!]$/u, ""))
  if (subject === undefined) return true
  const numbers = clauseNumberList(subject.replace(/ (?:match|the same|identical|different|совпадают|одинаковы|различаются)$/u, "")
    .replace(/ (?:with|с|со|vs\.?|&|match) /gu, " and "))
  const attached = new Set(sources.map(source => source.clause))
  return numbers !== "clarify" && numbers.length === attached.size && numbers.every(number => attached.has(number))
}

function describeWording(question: string, quotes: { text: string; clause: string }[], passages: ChatPassage[], wholeClauses: boolean) {
  const clarification = commitmentClarification(question, passages)
  if (clarification) return clarification
  const ru = /\p{Script=Cyrillic}/u.test(question)
  const compare = comparison.test(question)
  const show = /\b(?:show|quote|read)\b|покаж|прочит|цитир/iu.test(question)
  if ((compare || show) && !numbersMatch(question, quotes)) {
    return {
      answer: ru ? "Проверьте номера пунктов в вопросе. Уточните их или измените набор вложений." :
        "Check the clause numbers in your question. Correct the numbers or change the attached sources.",
      passages,
    }
  }
  const header: string[] = []
  if (compare && quotes.length > 1) {
    const groups = Map.groupBy(quotes.keys(), index => quotes[index].text)
    const subject = wholeClauses ? "пунктов" : "цитат"
    if (groups.size === 1) header.push(ru ? "Текст " + subject + " совпадает." : "The wording is identical.")
    else {
      header.push(ru ? "Текст " + subject + " различается." : "The wording differs.")
      for (const group of groups.values()) {
        if (group.length > 1) {
          const prefix = wholeClauses ? (ru ? "Совпадают вложения " : "Identical attachments ") :
            (ru ? "Совпадают цитаты " : "Identical quotes ")
          header.push(prefix + group.map(i => i + 1).join(", "))
        }
      }
      if (quotes.length === 2) {
        const diff = differences(quotes[0].text, quotes[1].text)
        if (diff.length && diff.length <= 8 && diff.join("\n").length <= 500) header.push(...diff)
      }
    }
  } else if (compare) header.push(ru ? "Для сравнения добавьте вторую цитату." : "Attach a second quote to compare wording.")
  else if (wholeClauses) {
    if (!show) header.push(ru ? "Локально я могу показать и сравнить текст выбранных пунктов." :
      "I can show and compare the selected clauses locally.")
  } else if (!show || /\b(?:clause|checks?|links?)\b|пункт|проверк|ссылк/iu.test(question)) {
    header.push(ru ? "Локально я могу показать и сравнить только текст прикреплённых цитат." :
      "With quotes attached I can only show and compare their wording locally.")
  }

  if (compare && !wholeClauses) {
    header.push(ru ? "Сравнение касается только прикреплённых цитат. Юридические последствия не оценивались." :
      "This compares only the attached quotes. Legal effect has not been assessed.")
  } else if (compare || /\b(?:legal|law|valid|enforceable|rights?)\b|закон|правов|юридич/iu.test(question)) {
    header.push(ru ? "Я сравниваю только текст. Юридические последствия не оценивались." :
      "This compares wording only. Legal effect has not been assessed.")
  }

  // A local answer fits 4,000 database characters. Keep every numbered link,
  // including when eight maximum-length quotes leave no room for labels.
  const lines = (limit: number) => quotes.map(({ text }, i) => {
    const chars = Array.from(text)
    const excerpt = chars.length > limit ? chars.slice(0, limit).join("") + "…" : text
    return (i + 1) + ". " + passages[i].label + " · " + excerpt
  }).join("\n\n")
  const compose = (body: string) => [...header, body].join("\n\n")
  const initial = wholeClauses ? 4000 : 500
  let answer = compose(lines(initial))
  if (Array.from(answer).length > 4000) {
    header.push(wholeClauses ? (ru ? "Пункты сокращены. Откройте ссылки, чтобы увидеть полный текст." :
      "Clauses shortened. Open the links for the full wording.") :
      (ru ? "Цитаты сокращены. Откройте ссылки, чтобы увидеть полный текст." :
        "Quotes shortened. Open the links for the full wording."))
    const available = 4000 - Array.from(compose(lines(0))).length
    answer = compose(lines(Math.floor(available / quotes.length)))
  }
  return { answer, passages }
}
