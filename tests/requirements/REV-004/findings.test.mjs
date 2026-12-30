// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { parseContractReview, reviewInstructions, reviewWording } from "../../../src/server/contract-review.ts"

const paragraph = (text, parent) => ({ type: "doc", ...(parent && { attrs: { parent } }),
  content: [{ type: "paragraph", content: [{ type: "text", text }] }] })
const draft = {
  order: ["services", "payment", "acceptance", "termination"],
  clauses: {
    services: paragraph("The deposit falls due in 14 days."),
    payment: paragraph("Pay the balance within 15 days of acceptance.", "services"),
    acceptance: paragraph("Pay the balance within 30 days of acceptance."),
    termination: paragraph("Termination follows a missed payment."),
  },
}
const evidence = [
  { clause: "1.1", quote: "Pay the balance within 15 days of acceptance." },
  { clause: "2", quote: "Pay the balance within 30 days of acceptance." },
]
const edit = (clause, original) => ({ clause, original, replacement: "21 days",
  reason: "Align the due date.", expectedEffect: "One deadline applies." })
const finding = {
  kind: "contradiction", severity: "high", title: "Different dates for the balance", party: "Customer",
  risk: "It is unclear when the balance becomes overdue.", question: "", evidence,
  edits: [edit("1.1", "15 days"), edit("2", "30 days")],
}
const summary = "The deposit is separate from the balance."
const parse = (findings, drafting = true, document = draft) =>
  parseContractReview(JSON.stringify({ summary, findings }), document, 17, drafting)

test("REV-004 the whole outline includes nested numbers, rendered inline values, typed dependencies and table text without IDs", () => {
  const copy = structuredClone(draft)
  const secret = "7f25b55e-32c8-46e8-95f2-38e700d710f4"
  copy.clauses.termination.content[0].content.push(
    { type: "reference", attrs: { target: "payment", relationship: "exception", wording: "Subject to payment" } },
    { type: "hardBreak" },
    { type: "textVariable", attrs: { id: secret, name: "Internal variable", value: "£200" } },
    { type: "footnote", attrs: { text: "Unless waived." } },
  )
  copy.clauses.termination.content.push({ type: "table", content: [{ type: "tableRow", content: [
    { type: "tableCell", content: paragraph("Notice after 10 days.").content },
  ] }] })
  const rows = reviewWording(copy)
  assert.deepEqual(rows.map(item => item.clause), ["1", "1.1", "2", "3"])
  assert.equal(rows[1].heading, "Fees and payment")
  assert.deepEqual(rows[3].links, [{ clause: "1.1", relationships: ["exception"] }])
  assert.match(rows[3].text, /Subject to payment £200 \[Unless waived\.\] Notice after 10 days\./)
  assert(!JSON.stringify(rows).includes(secret))
  assert(!JSON.stringify(rows).includes("Internal variable"))
  assert.equal(reviewWording(draft)[0].text, "The deposit falls due in 14 days.")
})

test("REV-004 group two grounded edits by finding, keep dependencies separate and link evidence to the checked revision", () => {
  const risk = { ...finding, kind: "risk", severity: "medium", question: "Which date starts the grace period?",
    evidence: [evidence[1], { clause: "3", quote: "Termination follows a missed payment." }], edits: [] }
  const result = parse([finding, risk])
  assert.equal(result.summary, summary)
  assert.equal(result.review.clauseCount, 4)
  const [conflict, dependency] = result.review.findings
  assert.deepEqual(conflict.evidence, [
    { clause: "payment", label: "1.1. Fees and payment", revision: 17, quote: evidence[0].quote },
    { clause: "acceptance", label: "2. Delivery and acceptance", revision: 17, quote: evidence[1].quote },
  ])
  assert.deepEqual(conflict.edits.map(change => change.clause), ["payment", "acceptance"])
  assert.equal(new Set([conflict.id, dependency.id, ...conflict.edits.map(change => change.id)]).size, 4)
  assert.equal(dependency.kind, "risk")
  assert.equal(dependency.question, risk.question)
  assert.deepEqual(dependency.edits, [])
  assert.equal(parse([finding], false), null)
  assert.equal(parse([risk], false).review.findings[0].edits.length, 0)
  assert.deepEqual(parse([], false), { summary, review: { clauseCount: 4, findings: [] } })
  assert.match(reviewInstructions(false), /Drafting is disabled/)
  assert(!reviewInstructions(true).includes("Drafting is disabled"))
})

test("REV-004 reject fabricated or ambiguous evidence and invalid or partial sets without retaining other findings", () => {
  const prompt = { ...finding, question: "Clarify?", edits: [] }
  for (const patch of [
    { title: "" }, { party: "  " }, { risk: " " }, { severity: "urgent" }, { kind: "case" }, { question: "Choose a date?" },
    { evidence: [evidence[0]] }, { evidence: [evidence[0], evidence[0]] },
    { evidence: [evidence[0], { ...evidence[1], quote: "Invented." }] },
    { evidence: [evidence[0], { ...evidence[1], clause: "2.1" }] },
    { evidence: [evidence[0], { ...evidence[1], quote: "balance" }] },
    { evidence: [evidence[0], { ...evidence[1], url: "https://example.org" }] },
    { edits: [edit("1", "14 days")] }, { edits: [edit("2", "invented")] },
    { edits: [edit("2", "30 days"), edit("2", "30")] },
    { edits: Array(9).fill(edit("2", "30 days")) }, { edits: [{ ...edit("2", "30 days"), status: "accepted" }] },
    { id: "supplied" }, { command: "change the agreement" }, { risk: "<script>alert()</script>" },
  ]) assert.equal(parse([prompt, { ...finding, ...patch }]), null, JSON.stringify(patch))
  const repeated = structuredClone(draft)
  repeated.clauses.payment.content.push(...draft.clauses.payment.content)
  assert.equal(parse([prompt], false, repeated), null)
  assert.equal(parse([finding, finding]), null)
  assert.equal(parse(Array(7).fill(prompt)), null)
  const wire = JSON.stringify({ summary, findings: [finding] })
  for (const text of [wire.slice(0, -2), wire.replace('"risk":', '"risk":"hidden","risk":'),
    wire.replace('"clause":', '"clause":"5","clause":'), wire.replace('"original":', '"original":"wrong","original":')]) {
    assert.equal(parseContractReview(text, draft, 17, true), null)
  }
})
