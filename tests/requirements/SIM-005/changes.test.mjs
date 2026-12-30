// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { dependencyMark } from "../../../src/lib/contract.ts"
import { scenarioSignals } from "../../../src/lib/scenario-rules.ts"
import { initialScenarios, compareScenarios, affectedScenarios } from "../../../src/lib/scenario-regression.ts"

const text = value => ({ type: "text", text: value })
function version(revision, values) {
  const clauses = Object.fromEntries(Object.entries(values).map(([key, value]) => [key,
    { type: "doc", content: [{ type: "paragraph", content: typeof value === "string" ? [text(value)] : value }] },
  ]))
  return { revision, draft: { clauses, order: Object.keys(values) } }
}
const settings = initialScenarios(3)
settings.selected = ["unpaid"]
settings.answers.unpaid = "yes"
const guard = "The Client must not use the work before payment."
const permission = "The Client may use the work before payment."
const invoice = "The Client must pay all invoices within 14 days."
const old = version(2, { payment: guard })
const current = version(3, { payment: permission })
function check(basis, saved, options = {}) {
  return compareScenarios(basis, saved, { ...settings, ...options }).findings[0]
}
const payments = (a, b, role = "supplier") => check(version(2, { payment: a }), version(3, { payment: b }), { role })

test("SIM-005 a removed negation introduces exposure for one party and addresses it for the other", () => {
  const finding = check(old, current)
  assert.equal(finding.change, "new")
  assert.equal(finding.reason, "adverse")
  assert.equal(finding.before.evidence[0].quote, guard)
  assert.equal(finding.before.evidence[0].revision, 2)
  assert.equal(finding.after.evidence[0].quote, permission)
  assert.equal(finding.after.evidence[0].revision, 3)
  assert.equal(check(old, current, { role: "client" }).change, "resolved")
  assert.equal(payments(permission, guard).change, "resolved")
  assert.equal(payments(permission, permission).change, "remaining")
  assert.equal(payments(guard, guard).change, "steady")
  assert.equal(payments(invoice, invoice.replace("must", "may")).change, "new")
  assert.equal(payments(guard, guard + " " + permission).reason, "conflict")
})

test("SIM-005 compare payment time limits only under like conditions and include variable values", () => {
  const thirty = invoice.replace("14", "30")
  const longer = payments(invoice, thirty)
  assert.equal(longer.change, "weaker")
  assert.equal(longer.reason, "longer")
  assert.equal(payments(thirty, invoice).change, "stronger")
  assert.equal(payments(thirty, invoice, "client").change, "weaker")
  assert.equal(payments(invoice, thirty, "client").change, "stronger")
  for (const term of ["The Client shall pay within 14 days.", "Payment is due within 14 days of the invoice date.",
    "Invoices must be paid within 14 days of receipt.", "The Client must pay the fees within 14 days."]) {
    assert.equal(payments(term, term.replace("14", "30")).change, "weaker", term)
  }
  assert.equal(payments(thirty, invoice + " The Client may use the work before paying the invoice.").change, "new")
  assert.equal(payments(thirty, invoice + " A separate invoice policy may apply.").change, "review")
  assert.equal(payments(invoice, thirty.replace("days", "business days")).change, "review")
  assert.equal(payments(invoice, invoice.replace("days", "days of acceptance")).change, "review")
  assert.equal(payments(invoice, invoice + " " + thirty).reason, "conflict")
  const variable = { type: "textVariable", attrs: { name: "Period", value: "30", id: "cafebabe-1234-1234-1234-123456789012" } }
  const item = payments(invoice, [text("The Client must pay all invoices within "), variable, text(" days.")])
  assert.equal(item.change, "weaker")
  assert.equal(item.after.evidence[0].quote, thirty)
})

test("SIM-005 preserve removed evidence and distinguish deleting an adverse clause from fixing it", () => {
  const replacement = version(3, { services: "Provide an itemised estimate." })
  const comparison = compareScenarios(old, replacement, settings)
  assert.deepEqual(comparison.unmatched.map(link => [link.clause, link.revision]), [["services", 3]])
  assert.equal(comparison.findings[0].change, "weaker")
  assert.deepEqual(comparison.findings[0].paths[0][0], {
    clause: "payment", revision: 2, label: "1. Fees and payment", excerpt: guard,
  })
  assert.equal(check(version(2, { payment: permission }), replacement).change, "review")
  assert.equal(payments(guard + " " + invoice, invoice).change, "weaker")
  assert.equal(payments("Services are described below.", guard).change, "stronger")
})

test("SIM-005 definition edits trace a cycle of references and marked dependencies through both versions", () => {
  const linked = (revision, wording) => version(revision, {
    definitions: [text(wording), { type: "reference", attrs: { target: "payment" } }],
    services: [text("See "), { type: "reference", attrs: { target: "business-day" } }],
    payment: [{ ...text(guard), marks: [{ type: dependencyMark, attrs: { target: "services" } }] }],
    confidentiality: "Keep fee details private.",
  })
  const a = linked(2, "Business Day excludes Saturdays. ")
  const b = linked(3, "Business Day includes Saturdays. ")
  const previous = compareScenarios(a, a, settings)
  const before = JSON.stringify(previous)
  assert.deepEqual(affectedScenarios(a, b, previous), ["unpaid"])
  const result = check(a, b)
  assert.equal(result.change, "review")
  assert.equal(result.reason, "linked")
  assert.deepEqual(result.paths.map(path => path.map(link => link.clause)),
    [["definitions", "services", "payment"], ["definitions", "services", "payment"]])
  assert.deepEqual(result.paths.map(path => path[0].revision), [2, 3])
  assert.equal(JSON.stringify(previous), before)
})

test("SIM-005 a revised invoice definition can qualify a shorter payment term even when both mention invoices", () => {
  const contract = (revision, definitions, wording) => version(revision, {
    definitions, payment: [{ ...text(wording), marks: [{ type: dependencyMark, attrs: { target: "definitions" } }] }],
  })
  const before = contract(2, "Invoice means a bill issued to the Client.", invoice.replace("14", "30"))
  const after = contract(3, "Invoice means a bill approved in writing by the Client.", invoice)
  const result = check(before, after)
  assert.equal(result.change, "review")
  assert.equal(result.reason, "linked")
  assert.deepEqual(result.paths.find(path => path.length > 1).map(link => link.clause), ["definitions", "payment"])
})

test("SIM-005 unrelated edits leave a finding intact and new topics invalidate an earlier absence", () => {
  const previous = compareScenarios(old, old, settings)
  const changed = version(3, { payment: guard, services: "Send reports on Fridays." })
  assert.deepEqual(affectedScenarios(old, changed, previous), [])
  assert.equal(check(old, changed).change, "steady")
  const blank = version(2, { payment: "No terms agreed." })
  assert.deepEqual(affectedScenarios(blank, current, compareScenarios(blank, blank, settings)), ["unpaid"])
  assert.deepEqual(affectedScenarios(old, version(3, { payment: [{ ...text(guard), marks: [{ type: "bold" }] }] }), previous), [])
  assert.throws(() => compareScenarios(old, current, { ...settings, baseline: 1 }))
})

test("SIM-005 retain results for other checks when an individual check fails or invents a quote", () => {
  const enabled = { ...settings, selected: ["unpaid", "source", "staff"] }
  const mixed = compareScenarios(old, current, enabled, (id, ...args) => {
    if (id === "staff") throw Error("Simulated failure")
    if (id === "source") return [{ clause: "payment", kind: "protection", quote: "Fabricated" }]
    return scenarioSignals(id, ...args)
  })
  assert.deepEqual(mixed.findings.map(item => item.change), ["failed", "failed", "new"])
})
