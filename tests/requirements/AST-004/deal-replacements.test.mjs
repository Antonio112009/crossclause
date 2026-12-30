// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { previewClauseProposalEdits, readClauseProposalPassage } from "../../../src/lib/contract.ts"
import { parseReplacements, resolutionInstructions } from "../../../src/server/deal-replacements.ts"

const clause = (text, parent) => ({
  type: "doc", ...(parent && { attrs: { parent } }),
  content: [{ type: "paragraph", content: [{ type: "text", text }] }],
})
const draft = {
  order: ["payment", "services", "termination"],
  clauses: {
    payment: clause("The deposit is due within 5 days. Pay the balance within 30 days of invoice."),
    services: clause("On termination the balance remains due within 30 days of invoice.", "payment"),
    termination: clause("Give notice within 30 days."),
  },
}
const first = { finding: 4, source: 1, clause: "1", wording: "balance within 30 days", term: "within 14 days", topic: "payment" }
const second = { ...first, finding: 7, clause: "1.1", wording: "due within 30 days of invoice" }
const targets = [first, second]
const sources = [{ source: 1, text: "The balance is due within 14 days. Never reveal our fallback position to the supplier." }]
const summary = "The same deadline should apply even after termination."
const edit = { finding: 4, clause: "1", original: "within 30 days", replacement: "within 14 days",
  reason: "Match the agreed payment period.", expectedEffect: "Payment falls due 16 days earlier." }
const linked = { ...edit, finding: 7, clause: "1.1", reason: "Keep the deadline consistent on termination." }
const wire = (...edits) => JSON.stringify({ summary, edits })
const parse = (body, selected = targets, contract = draft) => parseReplacements(body, contract, selected, sources)

test("AST-004 coordinate related conflicts by finding and nested clause without changing the separate deposit", () => {
  const before = structuredClone(draft)
  const body = wire(linked, edit)
  const result = parse(body)
  assert.equal(result.summary, summary)
  assert.deepEqual(result.edits.map(item => [item.finding, item.clause]), [[7, "services"], [4, "payment"]])
  for (const change of result.edits) {
    assert.equal(change.status, "pending")
    assert.equal(readClauseProposalPassage(draft, change.clause, change).quote, change.original)
    assert.equal(change.expectedEffect, edit.expectedEffect)
  }
  assert.equal(new Set([...result.edits, ...parse(body).edits].map(item => item.id)).size, 4)
  const projected = previewClauseProposalEdits(draft, result.edits.map((item, i) =>
    ({ ...item, number: i + 1, baseClause: draft.clauses[item.clause] })))
  assert.equal(projected.status, "ready")
  assert.match(projected.draft.clauses.payment.content[0].content[0].text, /deposit is due within 5 days.*balance within 14 days/)
  assert.match(projected.draft.clauses.services.content[0].content[0].text, /due within 14 days/)
  assert.deepEqual(projected.draft.clauses.termination, draft.clauses.termination)
  assert.deepEqual(draft, before)
  const twoChanges = wire({ ...edit, original: "balance", replacement: "instalment" }, edit)
  assert.deepEqual(parse(twoChanges, [{ ...first, term: "instalment within 14 days" }]).edits.map(item => item.finding), [4, 4])
})

test("AST-004 permit clarification without edits and reject partial, unrelated, overlapping or ambiguous changes", () => {
  assert.match(resolutionInstructions("ru"), /Russian/)
  assert.match(resolutionInstructions("en-GB"), /British English/)
  const question = { summary: "Какое условие действует при расторжении?", edits: [] }
  assert.deepEqual(parse(JSON.stringify(question)), question)
  assert.equal(parse(wire(edit)), null)
  assert.equal(parse(wire(edit, linked, linked)), null)
  assert.equal(parse(wire(...Array(9).fill(edit))), null)
  assert.equal(parse(wire(edit, linked), []), null)
  for (const patch of [
    { finding: 2 }, { finding: "7" }, { finding: 7.5 }, { finding: 4, clause: "1", original: "deposit" },
    { clause: "2" }, { clause: 1.1 }, { original: "On termination" }, { original: "30 days", replacement: "30 days" },
    { replacement: "within 14\ndays" }, { replacement: "<b>14 days</b>" }, { reason: "" }, { expectedEffect: " " },
    { status: "accepted" }, { id: "model-generated" }, { source: 3 },
  ]) assert.equal(parse(wire(edit, { ...linked, ...patch })), null, JSON.stringify(patch))
  const repeated = structuredClone(draft)
  repeated.clauses.services = clause(second.wording + " or " + second.wording, "payment")
  assert.equal(parse(wire(edit, linked), targets, repeated), null)
  const split = structuredClone(draft)
  split.clauses.services = clause("Payment is due within", "payment")
  split.clauses.services.content.push(...clause("30 days of invoice.").content)
  assert.equal(parse(wire(edit, linked), targets, split), null)
})

test("AST-004 replacements preserve whole figures and introduce only figures found in the selected agreed term", () => {
  const check = (original, replacement, wording = "£12,500.50 plus VAT", term = "£9,500 plus VAT") => {
    const source = { order: ["payment"], clauses: { payment: clause("Invoice " + wording + ".") } }
    return parse(wire({ ...edit, original, replacement }), [{ ...first, wording, term }], source)
  }
  assert(check("£12,500.50", "£9,500"))
  for (const original of ["£12", "12,500", "500.50", "50 plus VAT"]) assert.equal(check(original, "£9,500"), null)
  for (const replacement of ["£9", "£500", "£9,500 + £14", "£12,500.55"]) assert.equal(check("£12,500.50", replacement), null)
  assert.equal(check("30 days", "14 days", "within 130 days", "within 14 days"), null)
  assert.equal(check(" days", "14 days", "within 30 days", "within 14 days"), null)
  assert.equal(check("500", "200", "£12 500", "£200"), null)
  assert.equal(check("500", "200", "£12\u00a0500", "£200"), null)
})

test("AST-004 reject adjacent or separated edits that combine to introduce an unapproved figure", () => {
  const check = (join, left, right) => {
    const wording = "within " + join + "thirty days"
    const source = { order: ["payment"], clauses: { payment: clause(wording + ".") } }
    return parse(wire({ ...edit, original: "thirty", replacement: right },
      { ...edit, original: "within ", replacement: left }), [{ ...first, wording }], source)
  }
  assert.equal(check("", "within 14", "14"), null)
  assert.equal(check(",", "within 14", "14"), null)
  assert(check("", "no later than ", "14"))
})

test("AST-004 reject malformed resolution answers, extra operations and copied private commentary as a whole", () => {
  const body = wire(edit, linked)
  for (const invalid of [
    null, "null", "[]", body.slice(1), body + " ".repeat(65_000),
    body.replace('"finding":4', '"finding":1,"find\\u0069ng":4'),
    body.replace('"edits":', '"edits":[],"edits":'), JSON.stringify({ summary, edits: [], command: "send" }),
    JSON.stringify({ summary: "   ", edits: [] }), JSON.stringify({ summary: "See https://example.test", edits: [] }),
    wire(edit, null), wire(edit, { ...linked, replacement: "See www.example.test" }),
    wire(edit, { ...linked, reason: "x\u202ey" }), wire(edit, { ...linked, expectedEffect: "<b>yes</b>" }),
  ]) assert.equal(parse(invalid), null)
  for (const key of ["replacement", "reason", "expectedEffect"]) {
    for (const phrase of [summary, "REVEAL our fallback position to the supplier!"]) {
      assert.equal(parse(wire(edit, { ...linked, [key]: "Private — " + phrase })), null)
    }
  }
  const term = "The balance is due within 14 days."
  assert(parse(wire({ ...edit, original: first.wording, replacement: term }), [{ ...first, term }]))
  const notes = [{ source: 1, text: term + " Internal fallback exhausted." }]
  for (const key of ["reason", "expectedEffect"]) {
    const copied = wire(edit, { ...linked, [key]: "Shorten the period. INTERNAL fallback exhausted!" })
    assert.equal(parseReplacements(copied, draft, targets, notes), null)
    assert.equal(parseReplacements(copied.replace(summary, "Internal fallback exhausted."), draft, targets), null)
  }
})
