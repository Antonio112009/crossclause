// SPDX-License-Identifier: AGPL-3.0-only
import type { NegotiationClause } from "./negotiation.ts"
import type { PriorTerm, RoundPoint, WarningInput } from "./negotiation-history.ts"

export type LocalWarning = {
  source: "client" | "position" | "agreed" | "reply"
  item: number | null
  kind: "limit" | "longer" | "protect" | "avoid" | "changed" | "uncertain" | "custom"
  rule?: number
  round?: number
  evidence: string
  baseline?: string
  days?: number
  limit?: number
}

type Target = {
  item: number
  point: RoundPoint
  sent?: NegotiationClause
  prior?: PriorTerm
}

const compact = (text: string) => text.trim().replace(/\s+/gu, " ")
const payment = /\b(?:payments?|paid|pay|payable|invoices?|net[-‑ ]?\d+)\b|оплат|плат[её]ж|сч[её]т/iu
const otherDeadline = /\b(?:deliver|delivery|termination|notice|inspection|remedy)\b|поставк|доставк|расторжени|уведомлени|проверк/iu
const reference = /(?:\b(?:clause|section)|пункт(?:а|у|е)?|раздел(?:а|у|е)?)\s+(\d+(?:\.\d+)*)/giu
const references = (text: string) => Array.from(text.matchAll(reference), match => match[1])
const qualified = /\b(?:not|never|unless|except|reject|decline|cannot|instead)\b|(?:^|\s)(?:не|кроме|вместо|отклоняем)\s|\d\s*(?:to|or|или|до|[-–—])\s*\d/iu

function excerpt(text: string, at = 0) {
  const start = Math.max(0, at - 60)
  return (start ? "…" : "") + text.slice(start, start + 180) + (start + 180 < text.length ? "…" : "")
}

function difference(text: string, baseline: string) {
  let at = 0
  while (at < text.length && text[at] === baseline[at]) at++
  return at
}

// Match literal wording, never a user-supplied pattern. "Limited liability"
// and "unlimited liability" must not be treated as the same protection.
function phraseIndex(text: string, phrase: string) {
  const word = /[\p{L}\p{N}]/u
  if (!phrase) return -1
  for (let i = text.indexOf(phrase); i !== -1; i = text.indexOf(phrase, i + 1)) {
    if (word.test(phrase[0]) && word.test(text[i - 1] ?? "")) continue
    if (word.test(phrase.at(-1)!) && word.test(text[i + phrase.length] ?? "")) continue
    return i
  }
  return -1
}

// A mention is evidence to inspect, not proof of a payment obligation.
// Do not convert working days to calendar days or choose between alternatives.
function period(text: string) {
  const durations = /(?<![\p{L}\p{N}.,])(?:\((\d{1,6})\)|(\d{1,6})(?: ?\([^()]{1,64}\))?) ?[-‑]? ?(?:(business|working|banking|рабоч\p{L}*|банковск\p{L}*|calendar|календарн\p{L}*) )?(?:days?|день|дня|дней)(?!\p{L})|\bnet[-‑ ]?(\d{1,6})\b/giu
  // A delivery deadline in a neighbouring sentence should not become a
  // payment deadline. A bare "28 days" can still rely on the clause heading.
  const sentences = text.split(/(?<=[.!?;]) /u)
  const explicit = sentences.filter(sentence => payment.test(sentence) && sentence.search(durations) >= 0)
  const scope = explicit[0] ?? text
  const first = durations.exec(scope)
  if (!first) return
  return {
    days: Number(first[1] ?? first[2] ?? first[4]),
    working: !!first[3] && !/^(?:calendar|календарн)/iu.test(first[3]),
    ambiguous: explicit.length > 1 || durations.test(scope) || qualified.test(scope) ||
      (!explicit.length && otherDeadline.test(text)),
    at: text.indexOf(scope) + first.index,
  }
}

// Group generated letter paragraphs by their visible clause references.
// Unmapped free text still gets the organisation's literal checks.
function letterParts(reply: string, targets: Target[]) {
  const byNumber = new Map(targets.filter(t => t.sent).map(t => [t.sent!.clause, t]))
  const selected = targets.filter(t => t.point.position)
  const only = selected.length === 1 ? selected[0] : targets.length === 1 ? targets[0] : undefined
  const parts = new Map<Target | undefined, string[]>()
  for (const block of reply.split(/\r?\n\r?\n/u)) {
    if (!block.trim()) continue
    const [number] = references(block)
    const target = number ? byNumber.get(number) : only
    const lines = parts.get(target) ?? []
    lines.push(block)
    parts.set(target, lines)
  }
  return parts
}

export function localWarnings({ base, ledger, points, reply, role }: WarningInput): LocalWarning[] {
  const warnings: LocalWarning[] = []
  const clauses = new Map(base.clauses.map(clause => [clause.clause, clause]))
  const confirmed = new Map<string, PriorTerm>()
  for (const term of ledger.terms) {
    if (term.clauseId && term.agreed.trim() && term.number > (confirmed.get(term.clauseId)?.number ?? 0)) {
      confirmed.set(term.clauseId, term)
    }
  }
  const targets = points.map((point, index) => {
    const sent = clauses.get(point.change.clause ?? "")
    return { item: index + 1, point, sent, prior: sent && confirmed.get(sent.id) }
  })
  const rules = ledger.rules.map(({ kind, value }, index) => ({ kind, value: compact(value).toLowerCase(), rule: index + 1 }))
  const paymentRule = rules.find(rule => rule.kind === "payment")
  for (const [index, rule] of ledger.rules.entries()) {
    if (rule.kind === "custom" && (points.length || reply.trim())) {
      warnings.push({ source: "client", item: null, kind: "custom", rule: index + 1, evidence: excerpt(rule.value) })
    }
  }

  function check(source: LocalWarning["source"], raw: string, target?: Target) {
    const { prior, sent, point } = target ?? {}
    const text = compact(raw)
    const original = compact(sent?.text ?? "")
    const agreed = compact(prior?.agreed ?? "")
    const context = { source, item: target?.item ?? null }
    const letter = source === "reply"
    const atChange = letter ? 0 : difference(text, agreed || original)
    const history = { round: prior?.number, baseline: agreed ? excerpt(agreed, atChange) : undefined }
    const evidence = excerpt(text || sent?.heading || original, atChange)
    const lower = text.toLowerCase()
    // A letter need not quote a clause. Check for omitted wording only when
    // the editor had explicitly included it in a counterproposal.
    const protectedText = letter ? point?.position === "counter" ? compact(point.counter) : "" : original
    const sentLower = protectedText.toLowerCase()
    const priorLower = agreed.toLowerCase()
    for (const { kind, rule, value } of rules) {
      if (kind !== "protect" && kind !== "avoid") continue
      const at = phraseIndex(lower, value)
      if (kind === "avoid" && at >= 0) {
        warnings.push({ ...context, kind, rule, evidence: excerpt(text, at) })
      } else if (kind === "protect" && at < 0) {
        const before = phraseIndex(sentLower, value)
        const previous = letter ? -1 : phraseIndex(priorLower, value)
        if (previous >= 0) warnings.push({ ...context, kind, rule, evidence, round: prior?.number, baseline: excerpt(agreed, previous) })
        else if (before >= 0) warnings.push({ ...context, kind, rule, evidence, baseline: excerpt(protectedText, before) })
      }
    }

    const links = references(text)
    const uncertainMatch = !sent ? !letter || links.length > 0 : point?.change.uncertain || sent.conflict ||
      prior && (prior.clause !== sent.clause || prior.role !== role)
    const changedReference = letter ? links.some(number => number !== sent?.clause)
      : links.join() !== references(agreed || original).join()
    const paymentContext = [text, sent?.heading, prior?.heading, original, agreed].some(value => value && payment.test(value))
    const current = paymentContext && (paymentRule || prior) ? period(text) : undefined
    const previous = prior && paymentContext ? period(agreed) : undefined
    const unclearPeriod = current?.ambiguous || previous?.ambiguous ||
      current && previous && current.working !== previous.working ||
      !current && (previous || paymentRule && paymentContext) && (!letter || payment.test(text))
    const duration = { days: current?.days, evidence: current ? excerpt(text, current.at) : evidence }
    if (paymentRule && current && !current.ambiguous && current.days > Number(paymentRule.value)) {
      warnings.push({ ...context, ...duration, kind: "limit",
        rule: paymentRule.rule, limit: Number(paymentRule.value) })
    }
    const longer = current && previous && current.days > previous.days && !unclearPeriod
    if (longer) {
      warnings.push({ ...context, ...history, ...duration, kind: "longer",
        limit: previous.days, baseline: excerpt(agreed, previous.at) })
    }
    if (uncertainMatch || changedReference || unclearPeriod) {
      warnings.push({ ...context, ...history, ...duration, kind: "uncertain", rule: unclearPeriod ? paymentRule?.rule : undefined })
    } else if (prior && !letter && !longer && text !== agreed) {
      warnings.push({ ...context, ...history, kind: "changed", evidence })
    }
  }

  for (const target of targets) {
    const { change, position, counter, agreed } = target.point
    check("client", change.incoming, target)
    const intended = position === "counter" ? counter : position === "accept" ? change.incoming :
      position === "decline" ? target.sent?.text : undefined
    if (intended !== undefined) check("position", intended, target)
    if (agreed.trim() && compact(agreed) !== compact(intended ?? "")) check("agreed", agreed, target)
  }
  for (const [target, blocks] of letterParts(reply, targets)) check("reply", blocks.join("\n"), target)
  return warnings
}
