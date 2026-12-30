// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { parseSemanticReview, parseSemanticStrengthening, semanticInstructions } from "../../../src/server/semantic-evidence.ts"

const context = {
  event: "The client ignored the handover.",
  condition: "Is the work subject to client testing?",
  applicability: "unknown",
  safeguards: ["Can silence trigger billing?"],
}
const paragraph = (text, parent) => ({ type: "doc", ...(parent && { attrs: { parent } }),
  content: [{ type: "paragraph", content: [{ type: "text", text }] }] })
const terms = ["The review period lasts five days.", "Invoices require express approval."]
const draft = {
  order: ["acceptance", "payment", "services"],
  clauses: {
    acceptance: paragraph("Delivery starts the review. " + terms[0]),
    payment: paragraph(terms[1], "acceptance"),
    services: paragraph("The supplier provides consulting services."),
  },
}
const finding = {
  criterion: 1, coverage: "partial", explanation: "Silence has no stated effect.",
  risk: "The buyer can block payment.", question: "Who checks for objections?",
  evidence: [
    { clause: "1", quote: terms[0], effect: "This sets a review window." },
    { clause: "1.1", quote: terms[1], effect: "An explicit response is required." },
  ],
}
const assessment = { summary: "The billing trigger needs clarification.", findings: [finding] }
const first = { clause: "1", original: terms[0],
  replacement: terms[0] + " Approval is deemed given if the client raises no objections within that period.",
  reason: "Specify the consequence of silence.", expectedEffect: "Approval can follow the review period." }
const second = { clause: "1.1", original: "express approval", replacement: "express or deemed approval",
  reason: "Align billing with acceptance.", expectedEffect: "Both forms of approval permit invoicing." }
const wire = (edits, reading = assessment) => JSON.stringify({ ...reading, edits })
const parse = (text, source = draft) => parseSemanticStrengthening(text, source, context)

test("SIM-003 strengthening is a distinct opt-in and a read-only replay rejects even empty edits", () => {
  const plain = semanticInstructions("ru")
  const strengthen = semanticInstructions("ru", true)
  assert.equal(plain, semanticInstructions("ru", false))
  assert.match(plain, /or propose edits/)
  assert(!plain.includes('"edits"'))
  for (const phrase of ["coordinated change set", "Russian", "cited quote", "leave edits empty", "Never invent amounts",
    "clause language", "private assessments", "Never assign IDs"]) assert(strengthen.includes(phrase), phrase)
  assert.equal(parse(JSON.stringify(assessment)), null)
  const review = parseSemanticReview(JSON.stringify(assessment), draft, context)
  assert(review)
  assert.deepEqual(parse(wire([])), { result: review, edits: [] })
  for (const edits of [[], [first, second]]) assert.equal(parseSemanticReview(wire(edits), draft, context), null)
})

test("SIM-003 one linked change set has fresh server identities and precise anchors in the cited revision", () => {
  const before = structuredClone(draft)
  const text = wire([first, second])
  const { result, edits } = parse(text)
  assert.deepEqual(result, parseSemanticReview(JSON.stringify(assessment), draft, context))
  assert.equal(new Set([...edits, ...parse(text).edits].map(edit => edit.id)).size, 4)
  assert.deepEqual(edits.map(edit => edit.clause), ["acceptance", "payment"])
  assert.equal(edits[1].label, "1.1. Fees and payment")
  for (const [index, edit] of edits.entries()) {
    const expected = [first, second][index]
    const body = draft.clauses[edit.clause].content[0].content[0].text
    assert.equal(body.slice(edit.from - 1, edit.to - 1), expected.original)
    assert.equal(edit.replacement, expected.replacement)
    assert.equal(edit.reason, expected.reason)
    assert.equal(edit.expectedEffect, expected.expectedEffect)
    assert.equal(edit.status, "pending")
  }
  assert.deepEqual(draft, before)
})

test("SIM-003 reject the entire batch for invalid, uncited, overlapping or ambiguous edits", () => {
  for (const patch of [
    { clause: "3", original: "consulting" }, { clause: "1", original: "Delivery starts" },
    { clause: "1.1", original: "five days" }, { clause: "payment" }, { clause: 1.1 },
    { clause: "1", original: "five days" }, { replacement: "express approval" }, { replacement: "" },
    { reason: " " }, { expectedEffect: null }, { status: "accepted" }, { id: "provider-id" },
    { replacement: "a\nb" }, { replacement: "<b>override</b>" }, { reason: "See https://example.test." },
  ]) assert.equal(parse(wire([first, { ...second, ...patch }])), null, JSON.stringify(patch))
  const duplicate = wire([first]).replace('"original":', '"original":"ignored","original":')
  assert.equal(parse(duplicate), null)
  assert.equal(parse(wire([]).replace('"edits":', '"edits":[{}],"edits":')), null)
  for (const edits of [[first, first], Array(9).fill(first), [null], null, {}]) assert.equal(parse(wire(edits)), null)
  const ambiguous = structuredClone(draft)
  ambiguous.clauses.payment = paragraph(terms[1] + " Delivery may also require express approval.", "acceptance")
  assert.equal(parse(wire([first, second]), ambiguous), null)
  const split = structuredClone(draft)
  split.clauses.payment = paragraph("Invoices require express", "acceptance")
  split.clauses.payment.content.push(...paragraph("approval.").content)
  assert.equal(parse(wire([first, second]), split), null)
})

test("SIM-003 scenario and assessment prose cannot be copied into the shared edits", () => {
  for (const field of ["replacement", "reason", "expectedEffect"]) {
    for (const privateText of [context.event, context.condition, ...context.safeguards, assessment.summary,
      finding.explanation, finding.risk, finding.question, finding.evidence[1].effect]) {
      assert.equal(parse(wire([first, { ...second, [field]: "Private — " + privateText.toUpperCase() }])), null)
    }
  }
})
