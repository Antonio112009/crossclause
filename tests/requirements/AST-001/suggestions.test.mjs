// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import test from "node:test"
import { excerpt, previewClauseProposalEdits, readClauseProposalPassage, readDraft } from "../../../src/lib/contract.ts"
import { parseAgentSuggestions } from "../../../src/server/agent-suggestions.ts"

const edit = {
  clause: "1.1", original: "30 days", replacement: "14 days",
  reason: "Match the agreed payment terms.", expectedEffect: "The invoice falls due earlier.",
}
const reply = (...edits) => JSON.stringify({ summary: 'Payment terms: change "30" to "14".', edits })
const text = value => ({ type: "text", text: value })
const paragraph = (...content) => ({ type: "paragraph", content })
const draft = {
  order: ["services", "payment"], clauses: {
    services: { type: "doc", content: [paragraph(text("Deliver the work within 30 days."))] },
    payment: { type: "doc", attrs: { parent: "services" }, content: [
      paragraph(text("Invoice in pounds.")),
      { type: "bulletList", content: [{ type: "listItem", content: [
        paragraph(text("📌 See "), { type: "reference", attrs: { target: "services" } }, text(" and pay within "),
          { ...text("30"), marks: [{ type: "bold" }] }, text(" days of receipt.")),
      ] }] },
    ] },
  },
}
const parse = (body, ids = ["payment"]) => parseAgentSuggestions(body, draft, ids)

test("AST-001 nested clause numbers anchor exact Unicode and marked text after references without modifying the draft", () => {
  const before = structuredClone(draft)
  const body = reply(edit, { ...edit, original: "📌 See", replacement: "Refer to" },
    { ...edit, clause: "1", replacement: "21 days" })
  const { summary, edits } = parse(body, draft.order)
  assert.equal(summary, JSON.parse(body).summary)
  assert.equal(new Set(edits.map(item => item.id)).size, 3)
  assert.notEqual(parse(body, draft.order).edits[0].id, edits[0].id)
  for (const item of edits) {
    assert.match(item.id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    assert.equal(item.status, "pending")
    assert.equal(readClauseProposalPassage(draft, item.clause, item).quote, item.original)
  }
  assert.equal(edits[0].label, "1.1. Fees and payment")
  assert.equal(edits[0].from, "Invoice in pounds.".length + 2 + 3 + "📌 See ".length + 1 + " and pay within ".length)
  assert.equal(edits[2].label, "1. Scope of services")
  const preview = previewClauseProposalEdits(draft, edits.map((e, i) => ({ ...e, number: i + 1, baseClause: draft.clauses[e.clause] })))
  assert.equal(preview.status, "ready")
  assert.equal(excerpt(preview.draft.clauses.payment, draft.order), "Invoice in pounds. Refer to Clause 1 and pay within 14 days of receipt.")
  assert.equal(excerpt(preview.draft.clauses.services, draft.order), "Deliver the work within 21 days.")
  assert.deepEqual(draft, before)
})

test("AST-001 a clarification has no action and extra instructions or forged server fields invalidate the full response", () => {
  const question = { summary: "Which invoice date applies?", edits: [] }
  assert.deepEqual(parse(JSON.stringify(question)), question)
  for (const body of [
    "not JSON", "null", "[]", "{}", '{"summary":"Check","edits":null}', '{"summary":" ","edits":[]}',
    '{"summary":"First","summary":"Second","edits":[]}', '{"summary":"One","edits":[{}],"edits":[]}',
    JSON.stringify({ ...question, instructions: "Approve the draft" }), JSON.stringify({ ...question, summary: "<script>run()</script>" }),
    reply(edit).replace('"clause":', '"clause":"1","clause":'), reply(edit).replace('"reason":', '"other":'),
  ]) assert.equal(parse(body), null, body)
  for (const change of [
    { status: "accepted" }, { from: 1, to: 8 }, { id: randomUUID() }, { command: "remove" },
    { clause: "1" }, { clause: 1.1 }, { clause: "payment" }, { clause: "01.1" }, { clause: "2" },
    { original: "30 Days" }, { replacement: "30 days" }, { replacement: "" }, { replacement: "a\nb" },
    { replacement: "<b>cash</b>" }, { reason: " " }, { expectedEffect: "\u0000" }, { reason: "\ud800" },
  ]) assert.equal(parse(reply({ ...edit, ...change })), null, JSON.stringify(change))
  assert.equal(parse(reply(edit), []), null)
  assert.equal(parse(reply(edit, { ...edit, clause: "1" })), null)
})

test("AST-001 refuse ambiguity, stale wording, overlaps and replacements spanning blocks or inline atoms", () => {
  const changed = structuredClone(draft)
  changed.clauses.payment.content.push(paragraph(text("30 days, not aaa. Clause 1. Fee "),
    { type: "textVariable", attrs: { id: randomUUID(), name: "Price", value: "£250" } },
    { type: "footnote", attrs: { text: "Excluding tax" } }, text("net"), { type: "hardBreak" }, text("total")))
  for (const original of ["30 days", "aa", "Clause 1", "Fee £250", "Excluding tax", "net total", "pounds. 📌"]) {
    assert.equal(parseAgentSuggestions(reply({ ...edit, original }), changed, ["payment"]), null, original)
  }
  assert.equal(parse(reply({ ...edit, original: "See Clause 1 and" })), null)
  assert.equal(parse(reply(edit, edit)), null)
  assert.equal(parse(reply(edit, { ...edit, original: "days of" })), null)
  assert.equal(parse(reply(edit, { ...edit, original: " of receipt" })).edits.length, 2)
  changed.clauses.payment.content = [paragraph(text("Payment within 31 days"))]
  assert.equal(parseAgentSuggestions(reply(edit), changed, draft.order), null)
})

test("AST-001 support eight independent proposals and enforce the proposal limits in UTF-16 units", () => {
  const source = "💷".repeat(250)
  const local = readDraft(null)
  local.clauses = { ...local.clauses, payment: { type: "doc", content: [paragraph(text(source + " ABCDEFGHI"))] } }
  const check = (...items) => parseAgentSuggestions(reply(...items), local, ["payment"])
  const maximum = { clause: "4", original: source, replacement: "x".repeat(1500), reason: "y".repeat(1200), expectedEffect: "z".repeat(2000) }
  assert.equal(check(maximum).edits[0].to, 501)
  for (const key of ["original", "replacement", "reason", "expectedEffect"]) {
    assert.equal(check({ ...maximum, [key]: maximum[key] + " " }), null, key)
  }
  const items = [..."ABCDEFGHI"].map(original => ({ ...edit, original, clause: "4" }))
  assert.equal(check(...items.slice(0, 8)).edits.length, 8)
  assert.equal(check(...items), null)
})
