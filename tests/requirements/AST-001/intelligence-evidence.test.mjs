// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { intelligenceInstructions, parseIntelligenceAnswer } from "../../../src/server/playbook-evidence.ts"

const description = "We provide services. Require payment within 14 days of receiving the invoice."
const draft = {
  name: "Payment timing", contractType: "Services", goal: "Check the payment deadline.",
  role: "supplier", profile: "nonPayment", steps: ["integrity", "review"], pause: "high",
  criteria: ["The invoice must be settled within 14 days of receipt."],
}
const clauses = [
  { clause: "1.2", heading: "Invoices", text: "The purchaser shall remit the sum within a fortnight of receipt." },
  { clause: "3", heading: "Schedule", text: "The purchaser has 30 days after receipt to pay." },
  { clause: "4", heading: "Insurance", text: "An uninsured loss of £10,000 is excluded. Subject to review. Subject to review." },
]
const evidence = clauses.slice(0, 2).map(({ clause, text }) => ({ clause, quote: text }))
const context = { allowed: ["integrity", "review"], clauses, sources: [description, "Ensure delivery is insured."], count: 2 }
const parse = (action, object, source = context) => parseIntelligenceAnswer(action, JSON.stringify(object), source)

test("AST-001 a playbook draft contains only editable requirements and permitted steps grounded in the description", () => {
  const source = { ...context, sources: [description], count: 0, clauses: [] }
  assert.deepEqual(parse("draft", draft, source), { status: "drafted", input: { ...draft, rules: [], clientId: null } })
  for (const patch of [
    { criteria: [] }, { criteria: ["Insure losses", " INSURE   LOSSES "] }, { criteria: ["Require payment within 30 days."] },
    { criteria: Array.from({ length: 7 }, (_, i) => "Check " + String.fromCharCode(97 + i)) },
    { criteria: ["x".repeat(401)] }, { criteria: ["<script>run()</script>"] }, { criteria: ["See https://example.test"] },
    { steps: ["attack"] }, { steps: ["review", "review"] }, { rules: [] }, { clientId: null }, { approval: true },
    { pause: "never" }, { profile: "custom" }, { role: "other" }, { goal: "Apply clause 14." },
  ]) assert.equal(parse("draft", { ...draft, ...patch }, source), null)
  assert.match(intelligenceInstructions("draft", "ru"), /Russian/)
})

test("AST-001 recommend only visible candidate positions with unique verbatim agreement evidence, or no match", () => {
  const match = { candidate: 1, reason: "Remittance timing is governed by receipt.", evidence: [evidence[0]] }
  for (const matches of [[], [match]]) assert.deepEqual(parse("recommend", { matches }), { status: "recommended", matches })
  for (const patch of [
    { candidate: "1" }, { candidate: 0 }, { candidate: 1.5 }, { candidate: 3 }, { reason: "See § 14" },
    { evidence: [] }, { evidence: [evidence[0], evidence[0]] }, { evidence: [{ ...evidence[0], clause: "3" }] },
    { evidence: [{ ...evidence[0], quote: "The" }] },
    { evidence: [{ ...evidence[0], quote: "Invoices" }] }, { evidence: [{ ...evidence[0], quote: "Pay immediately." }] },
    ...["insured", "£10", "Subject to review."].map(quote => ({ evidence: [{ clause: "4", quote }] })),
  ]) assert.equal(parse("recommend", { matches: [{ ...match, ...patch }] }), null)
  assert.equal(parse("recommend", { matches: [match, match] }), null)
  assert.equal(parse("recommend", { matches: [1, 2, 3, 4].map(candidate => ({ ...match, candidate })) },
    { ...context, count: 4, sources: Array(4).fill(description) }), null)
  const duplicate = JSON.stringify({ matches: [match] }).replace('"clause":', '"clause":"3","clause":')
  assert.equal(parseIntelligenceAnswer("recommend", duplicate, context), null)
})

test("AST-001 assess each criterion once, separating equivalent wording, contradictions and missing or ambiguous evidence", () => {
  const conflict = { criterion: 1, verdict: "conflict", severity: "high", reason: "A fortnight and 30 days cannot both set the same deadline.",
    next: "Align the schedule with the 14 day requirement.", evidence }
  const missing = { criterion: 2, verdict: "missing", severity: "medium", reason: "Delivery cover is not established.",
    next: "Request evidence of cover for delivery.", evidence: [] }
  assert.deepEqual(parse("assess", { findings: [missing, conflict] }), { status: "assessed", findings: [conflict, missing] })
  const supported = { ...conflict, verdict: "supported", severity: "none", evidence: [evidence[0]],
    reason: "A fortnight meets the 14 day deadline.", next: "Confirm the date of receipt." }
  const unclear = { ...missing, verdict: "unclear", severity: "low", evidence: [{ clause: "4", quote: "An uninsured loss of £10,000 is excluded." }],
    reason: "The exclusion leaves the actual delivery cover uncertain." }
  assert.deepEqual(parse("assess", { findings: [supported, unclear] }), { status: "assessed", findings: [supported, unclear] })
  for (const findings of [
    [conflict], [conflict, conflict], [missing, { ...conflict, criterion: 0 }], [missing, { ...conflict, evidence: [] }],
    [conflict, { ...missing, evidence }], [conflict, { ...missing, reason: "A 14 day deadline may apply to cover." }],
    [missing, { ...conflict, next: "Raise the deadline to 60 days." }], [missing, { ...conflict, severity: "none" }],
    [missing, { ...supported, severity: "high" }], [missing, { ...supported, evidence: [] }],
    [missing, { ...conflict, verdict: "pass" }], [missing, { ...conflict, edits: [] }],
  ]) assert.equal(parse("assess", { findings }), null)
  assert.equal(parseIntelligenceAnswer("assess", '{"findings":[', context), null)
})
