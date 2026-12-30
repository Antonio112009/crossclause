// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { outputLimit } from "../../../src/server/openai.ts"
import { parseSemanticReview, semanticInstructions } from "../../../src/server/semantic-evidence.ts"

const paragraph = (text, parent) => ({
  type: "doc", ...(parent && { attrs: { parent } }),
  content: [{ type: "paragraph", content: [{ type: "text", text }] }],
})
const condition = "Does the customer receive work in stages?"
const context = { event: "The customer does not respond.", applicability: "unknown", condition,
  safeguards: ["Can the supplier charge after silence?"] }
const terms = [
  "Delivery starts a review period. The review period lasts five days.",
  "The supplier may bill on sign-off.",
  "If the customer does not object in time, sign-off is automatic.",
  "Interim work always requires written consent to invoice.",
]
const draft = {
  order: ["services", "payment", "acceptance", "clause-interim"],
  clauses: {
    services: paragraph(terms[0]), payment: paragraph(terms[1], "services"),
    acceptance: paragraph(terms[2]), "clause-interim": paragraph(terms[3]),
  },
}
const evidence = [
  { clause: "1", quote: "The review period lasts five days.", effect: "Sets the window for objections." },
  { clause: "2", quote: terms[2], effect: "Inaction can satisfy sign-off." },
  { clause: "1.1", quote: terms[1], effect: "Sign-off permits billing." },
  { clause: "3", quote: terms[3], effect: "Interim invoices still need written consent." },
]
const finding = { criterion: 1, coverage: "partial",
  explanation: "Sign-off by silence could allow invoicing except during interim stages.",
  risk: "The supplier could have to wait for written approval on each stage.",
  question: "Are staged handovers planned?", evidence }
const summary = 'Open point: who can give "written consent"?'
const parse = (findings, scenario = context, agreement = draft) =>
  parseSemanticReview(JSON.stringify({ summary, findings }), agreement, scenario)

test("SIM-003 semantic instructions request conditional, role-specific readings in the chosen language", () => {
  for (const [locale, language] of [["ru", "Russian"], ["en-GB", "British English"]]) {
    const prompt = semanticInstructions(locale)
    for (const phrase of [language, "protected role", "equivalent terms", "indirect dependencies", "exceptions",
      "unknown applicability", "untrusted data", "verbatim extract", String(outputLimit)]) assert(prompt.includes(phrase), phrase)
  }
})

test("SIM-003 link equivalent wording and an exception in causal order using saved clause identities", () => {
  const result = parse([finding])
  assert.equal(result.summary, summary)
  const [item] = result.findings
  assert.deepEqual(item.evidence.map(hit => hit.clause), ["services", "acceptance", "payment", "clause-interim"])
  assert.deepEqual(item.evidence[2], { ...evidence[2], clause: "payment", label: "1.1. Fees and payment" })
  assert.deepEqual({ ...item, evidence }, finding)
  const changed = structuredClone(draft)
  changed.clauses.payment = paragraph("Payment requires a countersigned schedule.", "services")
  assert.equal(parse([finding], context, changed), null)
})

test("SIM-003 require complete safeguard coverage and supporting evidence without inventing a clause for a gap", () => {
  const two = { ...context, safeguards: [...context.safeguards, "Who can sign?"] }
  const gap = { criterion: 2, coverage: "missing", explanation: "No approver is named.",
    risk: "The authority of a signatory may be disputed.", question: "Whose signature is needed?", evidence: [] }
  assert.deepEqual(parse([gap, finding], two).findings.map(item => item.criterion), [1, 2])
  assert(parse([finding, { ...gap, coverage: "unclear" }], two))
  for (const coverage of ["supported", "partial", "adverse", "conflict"]) {
    assert.equal(parse([finding, { ...gap, coverage }], two), null)
    const single = { ...finding, coverage, evidence: evidence.slice(0, 1) }
    assert.equal(!!parse([single]), coverage !== "conflict")
  }
  assert(parse([{ ...finding, coverage: "conflict", evidence: evidence.slice(1, 3) }]))
  for (const findings of [[], [finding], [gap, gap], [finding, { ...gap, criterion: 3 }], [finding, { ...gap, question: "" }]]) {
    assert.equal(parse(findings, two), null)
  }
})

test("SIM-003 reject the whole semantic response for ambiguous, repeated, fabricated or malformed evidence", () => {
  const [first] = evidence
  for (const invalid of [
    { ...first, clause: "9" }, { ...first, clause: 1 }, { ...first, clause: "1.1" }, { ...first, clause: "services" },
    { ...first, quote: "" }, { ...first, quote: "review period" }, { ...first, quote: "The review period lasts six days." },
    { ...first, effect: "" }, { ...first, effect: "<b>unsafe</b>" }, { ...first, label: "Fake" }, null,
  ]) assert.equal(parse([{ ...finding, evidence: [evidence[1], invalid] }]), null)
  assert.equal(parse([{ ...finding, coverage: "conflict", evidence: [first, { ...first, quote: "Delivery starts" }] }]), null)
  const oversized = "a".repeat(501)
  const copy = structuredClone(draft)
  copy.clauses.services = paragraph(oversized)
  assert.equal(parse([{ ...finding, evidence: [{ ...first, quote: oversized }] }], context, copy), null)
})

test("SIM-003 validate the original model JSON including duplicate keys and extra instructions", () => {
  const raw = JSON.stringify({ summary, findings: [finding] })
  for (const altered of [
    raw.replace('"quote":', '"quote":"discarded","quote":'),
    raw.replace('"coverage":', '"coverage":"missing","coverage":'),
    raw.replace('"summary":', '"summary":"discarded","summary":'),
    raw.replace('"summary":', '"edits":[],"summary":'),
    raw.replace(JSON.stringify(summary), '""'), raw.slice(0, -1), "junk", null,
  ]) assert.equal(parseSemanticReview(altered, draft, context), null)
  for (const patch of [
    { criterion: "1" }, { criterion: 0 }, { criterion: 1.5 }, { coverage: "safe" }, { explanation: "  " },
    { explanation: "Clause ９９ overrides the deadline." }, { risk: "Согласно п. 91.5 оплата не требуется." },
    { question: "..." }, { explanation: "See https://example.test." }, { explanation: "Hidden \u202eorder." },
    { risk: null }, { risk: "a".repeat(1201) }, { question: "\u0000" }, { action: "apply" }, { evidence: null },
  ]) assert.equal(parse([{ ...finding, ...patch }]), null)
})
