// SPDX-License-Identifier: AGPL-3.0-only
import type { ScenarioId, ScenarioPassage, ScenarioRole, ScenarioSignal } from "./scenarios.ts"

// A topic can occur anywhere. Direction needs a complete operative sentence,
// including the right actor and trigger. Unrecognised qualifications stay open.
function sentence(...forms: string[]) {
  return new RegExp("^(?:" + forms.join("|") + ")$", "u")
}

function when(trigger: string, action: string) {
  const condition = "(?:if|when|where) (?:" + trigger + ")"
  return condition + ",? " + action + "|" + action + " " + condition
}

const client = "(?:the )?(?:client|customer)"
const supplier = "(?:the )?(?:supplier|provider|contractor)"
const duty = "(?:must|shall|will)"
const permission = "(?:may|can|is entitled to)"
const prohibition = "(?:must not|shall not|may not|cannot|is not entitled to)"
const work = "(?:the )?(?:work|software|product|deliverables?)"
const period = "(?:[1-9][0-9]{0,3}|one|two|three|four|five|six|seven|eight|nine|ten|fourteen|thirty) (?:(?:calendar|business|working) )?days?"
const response = "(?:respond|reply|object|reject " + work + ")"
const silent = client + " (?:does not|fails to) " + response + "(?: within " + period + ")?"
const deemed = work + " (?:is|will be|shall be) deemed accepted"
const materials = "(?:the )?(?:(?:required|necessary|client) )?(?:materials|inputs|information|access)"
const late = client + " (?:delays (?:providing|supplying|delivering) " + materials +
  "|(?:provides|supplies|delivers) " + materials + " late|fails to (?:provide|supply) " + materials + " on time)" +
  "|(?:the )?client materials are (?:late|delayed)"
const deadline = "(?:the )?(?:delivery |project )?(?:deadlines?|dates?|timetable)"
const staff = "(?:key|named) (?:staff|personnel|team members?|employees?)"
const absent = staff + " (?:is|are|becomes?) unavailable"
const api = "(?:(?:a |the )?(?:third-party |external )?apis?)"
const outage = "(?:an? )?(?:(?:third-party |external )?api (?:outages?|failures?|downtime)|outage of " + api + ")"
const down = api + " (?:fails?|(?:is|becomes?) unavailable|goes (?:down|offline))"
const fees = "(?:the )?(?:service )?(?:prices?|fees?|charges?|rates?)"
const apiPrice = api + " (?:costs?|fees?|prices?|charges?)"
const rises = apiPrice + " (?:rises?|increases?|go(?:es)? up)"
const passOn = "pass on (?:any |all )?(?:documented )?(?:increases? in " + apiPrice + "|" + apiPrice + " increases?)(?: to " + client + ")?"
const code = "(?:the )?source code"
const prepayment = "(?:before (?:full |final )?payment|before paying(?: in full| (?:the |all )?invoices?)?|without paying|until (?:full |final )?payment(?: is received| has been received)?|until all invoices (?:are|have been) paid(?: in full)?)"
const use = "(?:use|deploy|distribute|publish) " + work
const termination = "(?:on|upon|following|after) termination(?: of (?:the |this )?agreement)?"
const completed = "(?:(?:all |the )?(?:completed work|work (?:done|performed|completed))|services (?:performed|provided|rendered))(?: (?:up to|before|prior to) termination)?"
const partial = "(?:partial (?:performance|delivery|completion)|(?:incomplete|partially completed|unfinished) work)"
const insolvency = client + " (?:becomes? insolvent|is insolvent|enters (?:administration|liquidation))"
const suspend = "(?:suspend (?:the )?(?:services|work|performance)|terminate (?:the |this )?agreement)"

type Rule = Record<ScenarioRole, RegExp> & {
  topic: RegExp
  both?: RegExp
  supplierOnly?: RegExp
  clientOnly?: RegExp
}

const rules: Record<ScenarioId, Rule> = {
  materials: {
    topic: /\b(?:materials|(?:client|customer) inputs?|(?:provid\w+|suppl\w+) (?:the )?(?:required )?(?:information|access|inputs))\b/u,
    both: sentence(when(late, deadline + " (?:is|are|will be|shall be) extended (?:only )?by the (?:period of |actual )?delay")),
    supplier: sentence(
      when(late, supplier + " " + permission + " (?:extend " + deadline + "|suspend (?:the )?work)"),
      when(late, deadline + " (?:is|are|will be|shall be) extended(?: accordingly)?"),
      supplier + " is not liable for delays? caused by (?:the )?(?:late delivery of |late )" + materials,
    ),
    client: sentence(
      when(late, supplier + " " + prohibition + " extend " + deadline),
      supplier + " " + duty + " (?:still )?meet " + deadline + " despite (?:late |delayed )" + materials,
    ),
  },
  silence: {
    topic: /\b(?:silence|acceptance|accepted|deemed approval|failure to respond|no response|accept (?:or reject|the (?:work|deliverables?)))\b/u,
    supplier: sentence(
      when(silent, deemed),
      deemed + " after " + period + "(?: (?:of silence|without (?:written )?(?:objection|rejection|a response)))?",
      when(silent, client + " (?:is|will be|shall be) deemed to have accepted " + work),
      "(?:silence|failure to respond(?: within " + period + ")?) (?:constitutes|means|counts as|is deemed) acceptance",
    ),
    client: sentence(
      "(?:silence|failure to respond) (?:does not|shall not|will not) (?:constitute|mean|count as) acceptance",
      when(silent, work + " (?:is not|will not be|shall not be) deemed accepted"),
      "acceptance requires (?:the )?(?:client['’]s )?(?:express )?written (?:approval|confirmation|consent)",
    ),
  },
  staff: {
    topic: /\b(?:(?:key|named|replacement) (?:staff|personnel|employees?|team members?)|staff (?:absence|unavailability))\b/u,
    both: sentence(supplier + " " + permission + " replace (?:unavailable )?" + staff + " with equally qualified (?:staff|personnel)"),
    supplier: sentence(
      supplier + " " + permission + " (?:replace|substitute) (?:unavailable )?" + staff,
      when(absent, supplier + " " + permission + " (?:appoint|provide) (?:a )?(?:qualified )?replacements?"),
    ),
    client: sentence(
      supplier + " " + prohibition + " replace " + staff + "(?: without (?:the )?client['’]s (?:prior )?(?:written )?consent)?",
      supplier + " " + duty + " obtain (?:the )?client['’]s (?:prior )?(?:written )?approval before replacing " + staff,
    ),
    clientOnly: sentence(
      when(absent, supplier + " " + duty + " (?:appoint|provide) (?:a )?(?:suitably |equally )?qualified replacements?"),
      supplier + " " + duty + " replace unavailable " + staff + " with (?:equally |suitably )?qualified (?:staff|personnel)",
    ),
  },
  outage: {
    topic: /\b(?:apis?|external service|third-party service)\b.{0,60}\b(?:outages?|failures?|down|offline|downtime|unavailable|fails?)\b|\b(?:outage|failure) of (?:an? |the )?(?:external |third-party )?api\b/u,
    supplier: sentence(
      supplier + " (?:is not|shall not be|will not be) (?:liable|responsible) for (?:delays? caused by |losses caused by )?" + outage,
      when(down, supplier + " " + permission + " (?:suspend (?:the )?services|extend " + deadline + ")"),
    ),
    client: sentence(
      supplier + " (?:is|remains|shall be|will be) (?:liable|responsible) for " + outage,
      when(down, supplier + " " + duty + " (?:provide (?:a workaround|an alternative service)|notify " + client + ")"),
      when(down, client + " " + permission + " terminate (?:the |this )?agreement"),
    ),
  },
  pricing: {
    topic: /\b(?:api|third-party|external) (?:costs?|charges?|fees?|prices?|pricing)\b|\b(?:price|fee|cost) (?:increases?|rises?|changes?)\b/u,
    supplier: sentence(
      when(rises, supplier + " " + permission + " (?:increase|raise) " + fees),
      supplier + " " + permission + " " + passOn,
      client + " " + duty + " (?:pay|bear|absorb) (?:any |all )?increases? in " + apiPrice,
    ),
    client: sentence(
      when(rises, supplier + " " + prohibition + " (?:increase|raise) " + fees),
      supplier + " " + prohibition + " " + passOn,
      supplier + " " + duty + " (?:absorb|bear) (?:any |all )?increases? in " + apiPrice,
      fees + " (?:are|remain) fixed despite increases? in " + apiPrice,
      "(?:any |all )?(?:fee|price) (?:increases?|changes?) require(?:s)? (?:the )?(?:client['’]s )?(?:prior )?written (?:consent|approval)",
      "(?:fee|price) increases are capped at [1-9][0-9]?%(?: per year)?",
    ),
  },
  source: {
    topic: /\b(?:source code|source files?|code repository)\b/u,
    supplier: sentence(
      supplier + " (?:owns|retains (?:ownership of|all rights to)) " + code,
      supplier + " (?:is not required to|need not) (?:provide|deliver|disclose) " + code,
      code + " is excluded from (?:the )?deliverables",
    ),
    client: sentence(
      supplier + " " + duty + " (?:provide|deliver|transfer|hand over) " + code + "(?: to " + client + ")?(?: on request)?",
      client + " (?:owns|is entitled to receive) " + code,
      code + " (?:must|shall) be (?:provided|delivered|transferred) to " + client + "(?: on request)?",
    ),
  },
  unpaid: {
    topic: /\b(?:invoices?|unpaid (?:work|deliverables?)|(?:before|after|until|without|on) (?:full |final )?(?:payment|paying)|payment (?:is due|terms|deadline)|pay (?:within|(?:the |all )?fees))\b/u,
    supplier: sentence(
      client + " " + prohibition + " " + use + " " + prepayment,
      client + " (?:may|can) only " + use + " after (?:full )?payment",
      client + " " + prohibition + " use unpaid (?:work|deliverables?)",
    ),
    client: sentence(
      client + " " + permission + " " + use + " " + prepayment,
      client + " " + permission + " use unpaid (?:work|deliverables?)",
    ),
  },
  termination: {
    topic: /\b(?:termination|terminate[ds]?|cancellation|early exit)\b/u,
    supplier: sentence(termination + ",? " + client + " " + duty + " pay (?:all remaining fees|for undelivered work)"),
    supplierOnly: sentence(
      termination + ",? " + client + " " + duty + " pay for " + completed,
      client + " " + duty + " pay for " + completed + " " + termination,
      termination + ",? " + supplier + " is entitled to payment for " + completed,
    ),
    client: sentence(
      termination + ",? " + client + " (?:need not pay|owes no payment) for " + completed,
      client + " " + permission + " terminate (?:the |this )?agreement without paying for " + completed,
    ),
    clientOnly: sentence(termination + ",? " + supplier + " " + duty + " refund (?:all )?(?:(?:unused|unearned) fees|fees for undelivered work)"),
  },
  partial: {
    topic: /\b(?:partial (?:performance|delivery|completion|payments?)|partially completed|unfinished work|incomplete work|pro rata|completed milestones?)\b/u,
    both: sentence(client + " " + duty + " pay (?:only )?for (?:each |all )?completed milestones?"),
    clientOnly: sentence("partial payments? (?:are|is) due only for (?:accepted work|completed milestones)"),
    supplier: sentence(
      client + " " + duty + " pay (?:pro rata )?for " + partial,
      supplier + " is entitled to (?:pro rata )?payment for " + partial,
    ),
    client: sentence(
      client + " (?:may withhold payment|need not pay|owes no payment) for " + partial,
      supplier + " " + duty + " refund (?:all )?fees for " + partial,
    ),
  },
  insolvency: {
    topic: /\b(?:insolvency|insolvent|bankruptcy|liquidation|enters administration)\b/u,
    supplier: sentence(
      when(insolvency, supplier + " " + permission + " " + suspend),
      supplier + " " + permission + " " + suspend + " (?:on|upon) (?:the )?client['’]s insolvency",
    ),
    client: sentence(
      when(insolvency, supplier + " " + prohibition + " " + suspend),
      when(insolvency, supplier + " " + duty + " continue (?:providing )?(?:the )?services"),
    ),
  },
}

const invoice = "(?:(?:all|each|every|the|an) )?(?:valid |undisputed )?invoices?"
const paymentTerm = sentence(
  "(?:" + client + " (" + duty + "|may) pay(?: (?:the fees|all fees|" + invoice + "))?" +
  "|payment is due|" + invoice + " (?:must be paid|shall be paid|are due|is due))" +
  " within ([1-9][0-9]{0,3}) (?:(business|working|calendar) )?days?" +
  "(?: (?:of|after|from) (?:receipt|invoice receipt|receipt of the invoice|(?:the )?invoice(?: date)?))?",
)

function invoiceSignal(sentence: string, role: ScenarioRole): Omit<ScenarioSignal, "clause" | "quote"> | undefined {
  const term = paymentTerm.exec(sentence)
  if (!term) return
  if (term[1] === "may") return { kind: role === "supplier" ? "exposure" : "mention", aspect: "payment" }
  return {
    kind: role === "supplier" ? "protection" : "mention", aspect: "payment", days: Number(term[2]),
    clock: term[3] === "business" || term[3] === "working" ? "business" : "calendar",
  }
}

export function scenarioSignals(id: ScenarioId, role: ScenarioRole, passages: ScenarioPassage[]): ScenarioSignal[] {
  const rule = rules[id]
  const signals: ScenarioSignal[] = []
  for (const { clause, text } of passages) {
    for (const part of text.split(/(?<=[.!?])\s+|(?<=;)\s+(?=(?:the )?(?:supplier|client|customer|provider|contractor) )/iu)) {
      const quote = part.trim()
      const words = quote.toLowerCase().replace(/\s+/gu, " ").replace(/[‐‑]/gu, "-").replace(/[.;]$/u, "")
      if (!rule.topic.test(words)) continue
      const term = id === "unpaid" && invoiceSignal(words, role)
      if (term) {
        signals.push({ clause, quote, ...term })
        continue
      }
      const protectedSide = rule[role].test(words) || rule.both?.test(words) ||
        (role === "supplier" ? rule.supplierOnly : rule.clientOnly)?.test(words)
      const other = role === "supplier" ? "client" : "supplier"
      const kind = protectedSide ? "protection" : rule[other].test(words) ? "exposure" : "mention"
      signals.push({ clause, quote, kind, ...(id === "unpaid" && kind !== "mention" && { aspect: "usage" }) })
    }
  }
  return signals
}
