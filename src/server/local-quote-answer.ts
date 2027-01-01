// SPDX-License-Identifier: AGPL-3.0-only
import { diffClauseWording } from "../lib/clause-wording-diff.ts"
import { resolveChatQuotes, type ChatRange } from "../lib/chat-quotes.ts"
import type { OrderedDraft } from "../lib/contract.ts"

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
  if (!resolved) return null
  const { quotes, passages } = resolved
  const ru = /\p{Script=Cyrillic}/u.test(question)
  const compare = /\b(?:compare|differences?|different|same|match|changed)\b|сравн|отлич|разниц|совпада/iu.test(question)
  const show = /\b(?:show|quote|read)\b|покаж|прочит|цитир/iu.test(question)
  const header: string[] = []
  if (compare && quotes.length > 1) {
    const groups = Map.groupBy(quotes.keys(), index => quotes[index].text)
    if (groups.size === 1) header.push(ru ? "Текст цитат совпадает." : "The wording is identical.")
    else {
      header.push(ru ? "Текст цитат различается." : "The wording differs.")
      for (const group of groups.values()) {
        if (group.length > 1) header.push((ru ? "Совпадают цитаты " : "Identical quotes ") + group.map(i => i + 1).join(", "))
      }
      if (quotes.length === 2) {
        const diff = differences(quotes[0].text, quotes[1].text)
        if (diff.length && diff.length <= 8 && diff.join("\n").length <= 500) header.push(...diff)
      }
    }
  } else if (compare) header.push(ru ? "Для сравнения добавьте вторую цитату." : "Attach a second quote to compare wording.")
  else if (!show || /\b(?:clause|checks?|links?)\b|пункт|проверк|ссылк/iu.test(question)) {
    header.push(ru ? "Локально я могу показать и сравнить только текст прикреплённых цитат." :
      "With quotes attached I can only show and compare their wording locally.")
  }

  if (compare || /\b(?:legal|law|valid|enforceable|rights?)\b|закон|правов|юридич/iu.test(question)) {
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
  let answer = compose(lines(500))
  if (Array.from(answer).length > 4000) {
    header.push(ru ? "Цитаты сокращены. Откройте ссылки, чтобы увидеть полный текст." :
      "Quotes shortened. Open the links for the full wording.")
    const available = 4000 - Array.from(compose(lines(0))).length
    answer = compose(lines(Math.floor(available / quotes.length)))
  }
  return { answer, passages }
}
