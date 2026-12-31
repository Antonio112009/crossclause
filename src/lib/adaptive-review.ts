// SPDX-License-Identifier: AGPL-3.0-only
import { planKinds, reviewPriorities, type PlanAdvice, type PlanKind } from "./chat-review-plan.ts"
import type { ChatMessage } from "./document-conversation.ts"
import { suggestTopic } from "./legal-research.ts"

export type AdaptiveAdvice = PlanAdvice & { source: PlanKind; clause?: string }

// Match restrictions independently of the positive intent parser. Negative
// lists can name several tools without repeating the verb.
const names: Record<PlanKind, RegExp> = {
  integrity: /\b(?:structure|integrity|references)\b|структур|целостност|ссылк/u,
  scenarios: /\bscenarios?\b|сценари/u,
  review: /\b(?:review|consistency|contradictions?|conflicts?|risks?)\b|согласованност|противореч|риск|провер\p{L}* (?:весь )?договор/u,
  attack: /\b(?:attack|challenge|opponent|weaknesses)\b|атак|оспар|оспор|оппонент|уязвим/u,
  memory: /\b(?:memory|facts?)\b|памят|факт/u,
  research: /\b(?:research|legal|law|statutes?|legislation|online|internet)\b|юридич|исследовани|закон|судебн|правов|онлайн|интернет/u,
  simulation: /\b(?:simulat\w*|disputes?|trial)\b|симуляц|моделиру|моделировани|(?:^| )спор/u,
  negotiation: /\b(?:negotiat\w*|counteroffer|counterproposal|reply)\b|переговор|ответ клиент|встречн\p{L}* предложен/u,
}
const negative = /(?:^| )(?:no|not|dont|never|without|skip|omit|avoid|exclude|except|не|без|исключи|пропусти|кроме)(?: |$)/u
const local = new Set<PlanKind>(["memory", "scenarios", "integrity"])

export function excludedChecks(goal: string): PlanKind[] {
  const excluded = new Set<PlanKind>()
  const text = goal.toLowerCase().replaceAll("ё", "е").replace(/(?<=\p{L})['’](?=\p{L})/gu, "")
    .replace(/^[ \t]*>.*$/gmu, "").replace(/«[^»]*»|“[^”]*”|‘[^’]*’|"[^"]*"|'[^']*'|\x60[^\x60]*\x60/gu, " ")
    .replace(/\bnot only\b|не только/gu, "")
  for (const phrase of text.split(/[.?!;\n]|\s(?:but|then|но|затем)\s/u)) {
    const words = phrase.replace(/[^\p{L}]+/gu, " ").trim()
    const index = words.search(negative)
    const restriction = index < 0 ? "" : words.slice(index)
    const localOnly = /\blocal(?: checks?)? only\b|\bonly local\b|только локальн|локально и только/u.test(words) ||
      /\b(?:ai|models?|paid)\b|(?:^| )(?:ии|модел[ьи]|платн\p{L}*)(?: |$)/u.test(restriction)
    const only = !localOnly && /\bonly\b|(?:^| )только(?: |$)|ничего больше/u.test(words)
    for (const kind of planKinds) {
      if ((localOnly && !local.has(kind)) || names[kind].test(restriction) || (only && !names[kind].test(words))) {
        excluded.add(kind)
      }
    }
  }
  return [...excluded]
}

const reasons = {
  "en-GB": {
    conflict: "The review found conflicting terms. Test which reading the other party could rely on.",
    risk: "The review flagged a serious risk. Check how the other party might exploit the wording.",
    challenge: "The opponent raised a challenge. Compare both arguments and identify the evidence each side needs.",
    dispute: "The review flagged a serious issue. Test the competing arguments and what evidence would resolve it.",
    law: "The finding cites a clause on a supported legal topic. Check the relevant sources and their scope.",
    structure: "A structural check flagged the draft. Check whether related obligations still agree.",
    exposure: "A scenario flagged possible exposure. Check whether other clauses close the gap.",
    defence: "A scenario flagged possible exposure. Test which argument the other party could make.",
    fact: "A company fact needs attention. Check the agreement for conflicting safeguards without sending the fact.",
    coverage: "A company fact needs attention. Screen the saved terms for gaps in scenario coverage locally.",
    wording: "Research suggested an edit. Check for conflicting obligations in the current agreement before changing it.",
  },
  ru: {
    conflict: "Проверка выявила противоречие. Выясните, на какое прочтение условий может опереться другая сторона.",
    risk: "Проверка выявила серьёзный риск. Выясните, как другая сторона может использовать формулировку.",
    challenge: "У оппонента есть возражение. Сопоставьте аргументы и проверьте, какие доказательства нужны каждой стороне.",
    dispute: "Проверка выявила серьёзную проблему. Сравните доводы сторон и выясните, какие доказательства помогут разрешить спор.",
    law: "Цитируемый пункт касается темы, доступной для исследования. Проверьте источники и применимость норм.",
    structure: "Есть замечания к структуре. Проверьте, согласуются ли связанные обязательства.",
    exposure: "Сценарий показал возможный пробел в защите. Проверьте, закрывают ли его другие пункты.",
    defence: "Сценарий показал возможный пробел в защите. Выясните, чем может воспользоваться другая сторона.",
    fact: "Факт о компании требует внимания. Проверьте договор на противоречия в условиях защиты без передачи самого факта.",
    coverage: "Факт о компании требует внимания. Проверьте локально, какие ситуации договор может не учитывать.",
    wording: "По итогам исследования предложена правка. До её внесения проверьте, нет ли противоречий в действующих условиях.",
  },
}

// Reasons are fixed descriptions of structured signals. Never carry over a
// model's instructions, pasted wording or a private assessment into a new step.
export function adaptiveAdvice(messages: readonly ChatMessage[], pending: readonly PlanKind[], allowed: readonly PlanKind[],
  locale: "ru" | "en-GB", goal: string): AdaptiveAdvice[] {
  const completed = messages.filter(message => message.role === "assistant" && message.plan).reverse()
  const available = new Set(allowed)
  const kindOf = (message: ChatMessage) => message.plan!.steps[message.plan!.stepIndex]
  for (const kind of [...pending, ...completed.map(kindOf), ...excludedChecks(goal)]) available.delete(kind)
  const advice: AdaptiveAdvice[] = []
  function offer(source: PlanKind, kind: PlanKind, reason: keyof typeof reasons.ru, clause?: string) {
    if (advice.length >= 2 || !available.delete(kind)) return
    advice.push({ source, kind, reason: reasons[locale][reason], ...(clause && { clause }) })
  }

  // Prioritise unresolved findings by severity, then the most recent result.
  for (const { finding, message } of reviewPriorities(completed).decisions) {
    const source = kindOf(message)
    const clause = finding.evidence[0]?.clause
    if (source === "attack" && finding.dispute) offer(source, "simulation", "challenge", clause)
    if (source === "review") {
      if (finding.kind === "contradiction") offer(source, "attack", "conflict", clause)
      else if (finding.severity === "high") offer(source, "attack", "risk", clause)
      if (finding.severity === "high") offer(source, "simulation", "dispute", clause)
    }
    const topic = finding.evidence.find(item => suggestTopic(item.quote))
    if (topic && finding.severity !== "low") offer(source, "research", "law", topic.clause)
  }
  for (const message of completed) {
    const source = kindOf(message)
    if (source === "research") {
      const edit = message.edits?.find(item => item.status === "pending")
      if (edit) offer(source, "review", "wording", edit.clause)
    }
    if (!message.plan?.local?.attention) continue
    if (source === "integrity") offer(source, "review", "structure", message.passages?.[0]?.clause)
    if (source === "scenarios") {
      offer(source, "review", "exposure")
      offer(source, "attack", "defence")
    }
    if (source === "memory") {
      offer(source, "review", "fact")
      offer(source, "scenarios", "coverage")
    }
  }
  return advice
}
