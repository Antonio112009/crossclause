// SPDX-License-Identifier: AGPL-3.0-only
import { createTranslator } from "next-intl"
import englishMessages from "../i18n/messages/en-GB.json" with { type: "json" }
import russianMessages from "../i18n/messages/ru.json" with { type: "json" }
import { chatClauseLimit } from "../lib/chat-clauses.ts"
import { clauseOutline } from "../lib/clause-hierarchy.ts"
import { targetTitle, type ClauseId, type OrderedDraft } from "../lib/contract.ts"
import type { ChatPassage } from "../lib/document-conversation.ts"
import { checkDraftIntegrity } from "../lib/draft-integrity.ts"

function normalise(question: string) {
  return question.trim().toLowerCase().replace(/\s+/gu, " ").replace(/[?.!]$/u, "")
    .replace(/^(?:please|can you|could you|пожалуйста)[, ]+/u, "")
}

export function commitmentClarification(question: string, passages: ChatPassage[]) {
  const text = normalise(question)
  const ru = /^(?:можем(?: ли)?(?: мы)?|мы можем|можно(?: ли)?(?: нам)?)(?: это)? (?:пообещать|обещать|гарантировать)(?: это)?$/u.test(text)
  if (!ru && !/^(?:can|could|should) we (?:promise|guarantee|commit to) (?:this|that|it)$/u.test(text)) return
  const answer = passages.length
    ? ru ? "Какой срок и какие условия нужно подтвердить? Структурная проверка не определяет, сможем ли мы выполнить обязательство."
      : "What deadline and conditions need confirming? A structural check cannot tell us whether we can deliver."
    : ru ? "Какое обязательство вы имеете в виду? Прикрепите пункт или цитату и укажите срок."
      : "Which commitment do you mean? Attach the clause or quote and tell me the deadline."
  return { answer, passages }
}

// Consume the complete request. A malformed list must never become a check of its first number or the entire draft.
function checkTarget(text: string) {
  const request = /^(?:(?:show (?:me )?|run |any )?(?:the |a )?(?:(?:structural |integrity )?checks?|integrity|findings?))(?: (.*))?$/u.exec(text)
    ?? /^(?:проверь(?:те)?|(?:покажи(?:те)? |какие )?(?:результаты проверки|проверка|замечания))(?: (.*))?$/u.exec(text)
  if (!request) return
  const subject = (request[1] ?? "").replace(/^(?:(?:the )?integrity of|for|in|of|on|к|по|в|для) /u, "")
  if (!subject && /^(?:check|проверь(?:те)?)$/u.test(text)) return "attached"
  if (!subject || /^(?:(?:(?:the|this) )?(?:whole )?(?:agreement|contract|document|draft|integrity)|(?:(?:весь|этот) )?(?:договор|документ|черновик))$/u.test(subject)) return "agreement"
  if (/^(?:this|it|(?:this|the|(?:the )?(?:attached|selected)) clause|это|этот пункт)$/u.test(subject)) return "single"
  if (/^(?:these|them|(?:these|the|(?:the )?(?:attached|selected)) clauses|их|(?:эти|выбранные|прикрепл[её]нные) пункты)$/u.test(subject)) return "attached"
  if (!/^(?:clauses?|пункт(?:а|е|у|ы|ов)?|[§#№])/u.test(subject)) return "clarify"
  const parts = subject.split(/, ?(?:(?:and|и) )?| (?:and|и) /u)
  if (parts.length > chatClauseLimit) return "clarify"
  const numbers = new Set<string>()
  for (const part of parts) {
    const number = /^(?:(?:clauses?|пункт(?:а|е|у|ы|ов)?) ?)?(?:[§#№] ?)?(\d+(?:\.\d+)*)$/u.exec(part)?.[1]
    if (!number || number.length > 120) return "clarify"
    numbers.add(number)
  }
  return [...numbers]
}

export function localStructuralAnswer(draft: OrderedDraft, revision: number, question: string, attached?: ClauseId | ChatPassage[]) {
  const target = checkTarget(normalise(question))
  if (!target) return
  const ru = /\p{Script=Cyrillic}/u.test(question)
  const outline = clauseOutline(draft)
  const selection = Array.isArray(attached) ? attached : undefined
  const cite = (clause: ClauseId): ChatPassage => {
    const title = outline.get(clause)!.number + ". " + targetTitle(clause, draft.clauses)
    const chars = Array.from(title)
    return { clause, revision, label: chars.length > 120 ? chars.slice(0, 119).join("") + "…" : title }
  }
  const clarify = () => ({
    answer: ru ? "Уточните, какие пункты проверить. Укажите до восьми номеров или прикрепите нужные пункты и напишите «Проверь эти пункты»."
      : "Which clauses should I check? Give up to eight numbers or attach the clauses and ask “Check these clauses”.",
    passages: selection ?? [],
  })
  let ids: ClauseId[] | undefined
  if (target === "clarify") return clarify()
  if (target === "attached" || target === "single") {
    if (selection && target === "single") return clarify()
    ids = typeof attached === "string" ? [attached] : selection?.map(p => p.clause)
    if (!ids?.length) return { answer: ru ? "Прикрепите пункт или укажите его номер в вопросе." :
      "Attach a clause or include its number in your question.", passages: [] }
  } else if (target === "agreement") {
    if (selection) return {
      answer: ru ? "Чтобы проверить весь договор, уберите прикреплённые пункты. Для проверки выбранных напишите «Проверь эти пункты»."
        : "Remove the attached clauses to check the whole agreement, or ask “Check these clauses” to check the selection.",
      passages: selection,
    }
  } else {
    const byNumber = new Map(Array.from(outline.values(), item => [String(item.number), item.id]))
    ids = []
    for (const number of target) {
      const id = byNumber.get(number)
      if (!id) return { answer: ru ? "В этой сохранённой редакции нет пункта с номером " + number + "." :
        "There is no clause " + number + " in this saved revision.", passages: selection ?? [] }
      ids.push(id)
    }
    if (selection) {
      const chosen = selection.map(item => item.clause)
      if (ids.length !== chosen.length || ids.some(id => !chosen.includes(id))) return clarify()
      ids = chosen
    }
  }

  const scope = ids
  const report = checkDraftIntegrity(draft)
  const findings = scope ? report.findings.flatMap(item => {
    // Count a duplicate once, against its first selected participant.
    const clause = scope.find(id => id === item.clause ||
      (item.kind === "repeated-number" && item.numbering.others.some(other => other.clause === id)))
    return clause ? [{ ...item, clause }] : []
  }).sort((a, b) => scope.indexOf(a.clause) - scope.indexOf(b.clause)) : report.findings
  const label = createTranslator({
    locale: ru ? "ru" : "en-GB", messages: ru ? russianMessages : englishMessages, namespace: "integrityFindings",
  })
  const visible = findings.slice(0, 8)
  const details = visible.map(item => {
    return cite(item.clause).label + " · " + label(`${item.kind}.label`, {
      count: "count" in item ? item.count : 1, number: item.kind === "repeated-number" ? item.numbering.number : "",
    })
  })
  if (!details.length) details.push(ru ? "Структурных замечаний нет." : "No structural issues found.")
  if (visible.length < findings.length) details.push(ru ? "Показаны первые восемь замечаний." : "Showing the first eight findings.")
  let title = ru ? "Проверка сохранённой редакции" : "Saved revision integrity check"
  if (ids) {
    const prefix = ru ? (ids.length === 1 ? "Пункт " : "Пункты ") : (ids.length === 1 ? "Clause " : "Clauses ")
    const numbers = ids.map(id => {
      const number = String(outline.get(id)!.number)
      return number.length > 120 ? number.slice(0, 119) + "…" : number
    }).join(", ")
    title = prefix + numbers + (ru ? " · Структурная проверка" : " · Structural check")
  }
  const passages = selection ?? (ids ?? [...new Set(visible.map(item => item.clause))]).map(cite)
  return { answer: title + " · " + findings.length + "\n\n" + details.join("\n"), passages }
}
