// SPDX-License-Identifier: AGPL-3.0-only
import { clauseOutline } from "./clause-hierarchy.ts"
import { contractParagraphs, targetTitle, type ClauseId, type OrderedDraft } from "./contract.ts"
import { criterionKeys, phraseWords, type CustomScenario, type CustomSpec, type CriterionKey } from "./custom-scenario.ts"
import { readTextVariable } from "./text-variables.ts"
import { experienceTopics, safeguards, type ExperienceOutcome, type ExperienceSpec,
  type ExperienceTopic, type Safeguard } from "./company-experience.ts"

const events: Record<ExperienceTopic, RegExp> = {
  rework: /\b(?:rework|revisions?|change orders?|change requests?|variations?|changes? (?:to|in) (?:the )?scope|out[- ]of[- ]scope|(?:additional|extra|further) (?:work|changes?|rounds?|services?|amendments?))\b/,
  payment: /\b(?:invoices?|invoicing|payment(?:s)?|fees?|payable|pay|paid)\b/,
  acceptance: /\b(?:accept(?:ance|ed)?|sign[- ]off|signed off|objections?|reject(?:ed|ion)?)\b/,
  termination: /\b(?:terminat(?:e[ds]?|ing|ion)|cancel(?:s|led|lation)?|early exit|end (?:this|the) agreement)\b/,
  handover: /\b(?:hand[- ]?over|ownership|transfer(?:s|red)?|source code|copyright|intellectual property|assign(?:ed|ment)?|licen[cs]e[ds]?)\b/,
  delay: /\b(?:delay(?:s|ed)?|late (?:delivery|materials|inputs?)|miss(?:es|ed)? (?:the |a )?deadline|failure to (?:deliver|supply|provide))\b/,
}

// Evidence must occur alongside the event. Titles can establish relevance only.
// Signals describe wording, never a legal conclusion about the clause.
const signals: Record<Safeguard, [RegExp, RegExp]> = {
  charge: [
    /\b(?:charg(?:ed|eable)|bill(?:ed|able)|invoiced) (?:for |at |separately\b|extra\b|in addition\b)|\b(?:separately (?:charged|billed|payable|invoiced)|chargeable|billable|(?:additional|extra|separate) (?:fees?|charges?|costs?|payment)|pay (?:extra|for))\b/,
    /\b(?:free(?: of charge)?|at no (?:additional |extra )?(?:charge|cost)|included in (?:the )?(?:price|fees?)|without (?:a |any )?(?:separate |additional |extra )?(?:charge|fee|cost)|unpaid|unlimited)\b/,
  ],
  approval: [
    /\b(?:(?:prior |advance )?written (?:approval|consent|agreement|authorisation|authorization)|(?:agreed|approved|authorised|confirmed) in writing|signed change order)\b/,
    /\b(?:verbal(?:ly)?|oral(?:ly)?|automatically approved|without (?:prior )?(?:written )?(?:approval|consent))\b/,
  ],
  deadline: [
    /\b(?:within|by|after|no later than|due in|at least) [1-9]\d{0,3} (?:business |calendar |working )?days?\b/,
    /\b(?:indefinitely|no (?:time limit|deadline)|whenever|at (?:its|their) discretion)\b/,
  ],
  notice: [
    /\b(?:written notification|written notice|notice in writing|notif(?:y|ied) [^.!?]{0,48}in writing)\b/,
    /\b(?:oral notice|verbal notice|without (?:written )?notice|no notice)\b/,
  ],
  settlement: [
    /\b(?:(?:on|after|upon|until|subject to|following) (?:receipt of )?(?:full payment|payment in full)|paid in full|pay(?:ment)? for (?:all )?(?:work|services) (?:done|performed|completed|provided|rendered))\b/,
    /\b(?:before (?:full )?payment|regardless of payment|without payment|forfeit\w*|unpaid)\b/,
  ],
  extension: [
    /\b(?:extension of (?:the )?(?:time|deadline)|(?:extend(?:s|ed)?|move[ds]?) (?:the |any )?(?:delivery |completion )?(?:date|deadline|timeline)|(?:deadline|date|timeline)s? (?:is |are |will be |shall be )?extended)\b/,
    /\b(?:unchanged|fixed deadline|no extension|time is of the essence)\b/,
  ],
}
const qualified = /\b(?:not|never|unless|except|waiv\w*|optional|may|might|could|need no|no (?:additional |extra |separate |prior )?(?:written )?(?:fees?|charges?|approval|payment|consent|notice|extension)|without)\b|n't\b|n’t\b/

type Signal = Safeguard | CriterionKey
type Evidence = { id: ClauseId; label: string; found: Set<Signal>; adverse: Set<Signal> }
type Passage = { id: ClauseId; label: string; words: string; heading?: boolean; uncertain?: boolean }

function collect(draft: OrderedDraft) {
  const outline = clauseOutline(draft)
  const passages: Passage[] = []
  const index = new Map<ExperienceTopic, Evidence[]>(experienceTopics.map(topic => [topic, []]))
  for (const id of draft.order) {
    const label = String(outline.get(id)!.number)
    const entries = new Map<ExperienceTopic, Evidence>()
    const include = (topic: ExperienceTopic) => {
      let entry = entries.get(topic)
      if (!entry) {
        entry = { id, label, found: new Set(), adverse: new Set() }
        entries.set(topic, entry)
        index.get(topic)!.push(entry)
      }
      return entry
    }
    const title = targetTitle(id, draft.clauses).toLowerCase()
    passages.push({ id, label, words: " " + phraseWords(title) + " ", heading: true })
    for (const topic of experienceTopics) if (events[topic].test(title)) include(topic)
    for (const paragraph of contractParagraphs(draft.clauses[id])) {
      const text = (paragraph.content ?? []).map(node => {
        if (node.marks?.some(mark => mark.type === "strike")) return " [deleted] "
        if (node.type === "textVariable") return readTextVariable(node.attrs)?.value ?? " "
        if (node.type === "hardBreak") return "\n"
        return node.text ?? " "
      }).join("").toLowerCase()
      for (const segment of text.split(/[.!?;\n]+/u)) {
        const sentence = segment.replace(/\s+/gu, " ")
        if (!sentence.trim()) continue
        const uncertain = qualified.test(sentence) || sentence.includes("[deleted]") || sentence.length > 500
        passages.push({ id, label, words: " " + phraseWords(sentence) + " ",
          uncertain: uncertain || /\b(?:no|optional|either|instead|exclud\w*|exempt\w*)\b/u.test(sentence) })
        for (const topic of experienceTopics) {
          if (!events[topic].test(sentence)) continue
          const evidence = include(topic)
          for (const key of safeguards) {
            const [positive, negative] = signals[key]
            const matches = positive.test(sentence)
            if (negative.test(sentence) || (uncertain && matches)) evidence.adverse.add(key)
            else if (matches) evidence.found.add(key)
          }
        }
      }
    }
  }
  return { index, passages }
}

// Only literal, normalised words can participate. The model cannot supply
// expressions, scripts or operations to execute on future contracts.
function customEvidence(passages: Passage[], scenario: CustomScenario) {
  const terms = (phrases: string[]) => phrases.map(phrase => " " + phraseWords(phrase) + " ")
  const triggers = terms(scenario.triggers)
  const tests = scenario.criteria.map(item => terms(item.phrases))
  const byClause = new Map<ClauseId, Evidence>()
  for (const { id, label, words, heading, uncertain } of passages) {
    if (!triggers.some(term => words.includes(term))) continue
    let entry = byClause.get(id)
    if (!entry) {
      entry = { id, label, found: new Set(), adverse: new Set() }
      byClause.set(id, entry)
    }
    if (heading) continue
    for (const [i, options] of tests.entries()) {
      if (options.some(term => words.includes(term))) {
        if (uncertain) entry.adverse.add(criterionKeys[i])
        else entry.found.add(criterionKeys[i])
      }
    }
  }
  return [...byClause.values()]
}

function evaluate(rows: Evidence[], spec: ExperienceSpec): ExperienceOutcome {
  if (!rows.length && spec.scope === "relevant") return { status: "outside", missing: [], clauses: [] }
  const missing = spec.safeguards.filter(key => !rows.some(row => row.found.has(key)))
  const adverse = rows.filter(row => spec.safeguards.some(key => row.adverse.has(key)))
  const status = adverse.length ? "conflict" : missing.length ? "missing" : "matched"
  const supporting = rows.filter(row => spec.safeguards.some(key => row.found.has(key)))
  const clauses = [...new Set([...adverse, ...supporting, ...rows])].slice(0, 6).map(({ id, label }) => ({ id, label }))
  return { status, missing, clauses }
}

// Scan each saved revision once, independent of the number of active rules.
// No contract text leaves the evaluator, even when extraction fails.
export function prepareExperience(draft: OrderedDraft): (spec: ExperienceSpec) => ExperienceOutcome {
  const failed = (): ExperienceOutcome => ({ status: "failed", missing: [], clauses: [] })
  try {
    const { index, passages } = collect(draft)
    return spec => {
      try {
        return evaluate(spec.topic === "custom" ? customEvidence(passages, spec.custom) : index.get(spec.topic)!, spec)
      } catch {
        return failed()
      }
    }
  } catch {
    return failed
  }
}

// Test the suggestion in isolation. Never merge it into the editor's draft.
export function checkSuggestedWording(spec: CustomSpec) {
  const paragraph = { type: "paragraph", content: [{ type: "text", text: spec.custom.wording }] }
  const id: ClauseId = "clause-suggestion"
  const clauses = { [id]: { type: "doc", content: [paragraph] } } as OrderedDraft["clauses"]
  return prepareExperience({ order: [id], clauses })(spec)
}
