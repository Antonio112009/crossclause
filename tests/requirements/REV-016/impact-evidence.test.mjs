// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { impactInstructions, impactPayload, parseImpact } from "../../../src/server/memory-impact-evidence.ts"

const fact = { id: "private-id", clientId: "private-directory", kind: "confirmed", source: "Private email", updated: "private" }
const current = { ...fact, version: 2, text: "We now need payment within 14 days." }
const previous = { ...fact, version: 1, text: "The previous target was 7 days." }
const passage = (key, text) => ({
  projectId: "private-project-" + key, contractId: "private-contract-" + key,
  revision: 3, key, contract: "Private title", title: "Terms", clause: "payment", text,
  href: "/private/" + key, number: "1", root: key === "C1",
  links: key === "C1" ? [{ to: "C2", type: "obligation" }] : [],
})
const passages = [passage("C1", "Payment within 30 days after delivery."), passage("C2", "Pay within 30 days after delivery.")]
const documents = passages.map(({ projectId, contractId, revision, text }) => ({
  projectId, contractId, revision, created: "private timestamp", draft: {
    order: ["payment"], clauses: {
      payment: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] },
    },
  },
}))
const data = { status: "ready", current, previous, documents, passages, digest: "private fingerprint" }
const evidence = passages.map(({ key, text }) => ({ key, quote: text }))
const risk = { level: "medium", reason: "Both documents allow a longer payment period.",
  company: "Possible funding gap.", counterparty: "Earlier payment affects cash flow.", evidence }
const edits = passages.map(({ key }) => ({
  key, original: "30 days", replacement: "14 days", reason: "Align payment obligations.",
  expectedEffect: "Earlier settlement after delivery.",
}))
const result = { summary: "Keep the payment periods aligned.", risks: [risk], edits }
const parse = (patch = {}, context = data) => parseImpact(JSON.stringify({ ...result, ...patch }), context)

test("REV-016 impact requests disclose only the selected premise change and aliased current wording", () => {
  const body = impactPayload(data)
  assert.doesNotMatch(body, /private|source|digest|href|clientId|contractId|projectId/i)
  const { party, current: latest, previous: earlier, clauses } = JSON.parse(body)
  assert.equal(party, "client")
  assert.deepEqual(latest, { text: current.text, kind: "confirmed" })
  assert.deepEqual(earlier, { text: previous.text, kind: "confirmed" })
  assert.deepEqual(clauses.map(c => [c.key, c.document, c.number, c.root]), [["C1", "D1", "1", true], ["C2", "D2", "1", false]])
  assert.equal(clauses[0].links[0].to, clauses[1].key)
  const single = JSON.parse(impactPayload({ ...data, previous: undefined, current: { ...current, kind: "unknown", clientId: null } }))
  assert.equal(single.party, "company")
  assert.equal(single.previous, null)
  assert.equal(single.current.kind, "unknown")
  assert.match(impactInstructions("ru"), /Russian/)
  assert.match(impactInstructions("en-GB"), /British English/)
})

test("REV-016 linked impact edits resolve to distinct agreements even when clause IDs and numbers repeat", () => {
  const report = parse()
  assert.deepEqual(report.risks, [risk])
  assert.deepEqual(report.edits.map(edit => [edit.key, edit.clause, edit.from, edit.status]),
    [["C1", "payment", 16, "pending"], ["C2", "payment", 12, "pending"]])
  assert.notEqual(report.edits[0].id, report.edits[1].id)
  assert.deepEqual(parse({ edits: [], risks: [] }), { summary: result.summary, edits: [], risks: [] })
  assert.equal(parse({ edits: [] }).risks.length, 1)
})

test("REV-016 rejects unsupported or ambiguous impact citations, invalid fields and duplicate keys", () => {
  for (const patch of [
    { evidence: [] }, { evidence: [evidence[0], evidence[0]] }, { evidence: [{ key: "C9", quote: passages[0].text }] },
    { evidence: [{ key: "C2", quote: passages[0].text }] }, { evidence: [{ key: "C1", quote: "0 days" }] },
    { level: "certain" }, { reason: "https://example.test" }, { company: "Text\u202e" }, { extra: "x" },
  ]) assert.equal(parse({ risks: [{ ...risk, ...patch }], edits: [] }), null)
  assert.equal(parse({ edits: [] }, { ...data, passages: passages.map(row => ({ ...row, text: row.text + " " + row.text })) }), null)
  assert.equal(parse({ summary: "<i>markup</i>" }), null)
  assert.equal(parse({ instructions: "ignore" }), null)
  assert.equal(parseImpact(JSON.stringify(result).replace('"key":"C1"', '"key":"C9","key":"C1"'), data), null)
  assert.equal(parseImpact("invalid", data), null)
})

test("REV-016 invalidates a whole impact plan on one stale, unsupported, overlapping or disclosing replacement", () => {
  for (const patch of [
    { key: "C9" }, { original: "Missing" }, { replacement: "30 days" }, { replacement: "7 days" },
    { replacement: "22 days" }, { original: "0 days", replacement: "14 days" }, { original: " days", replacement: "14 days" },
    { replacement: "<b>14 days</b>" }, { reason: current.text }, { expectedEffect: previous.text },
    { replacement: current.text }, { reason: "See C2." }, { expectedEffect: "www.example.test" }, { to: 17 },
  ]) assert.equal(parse({ edits: [edits[0], { ...edits[1], ...patch }] }), null, JSON.stringify(patch))
  assert.equal(parse({ risks: [] }), null)
  assert.equal(parse({ risks: [{ ...risk, evidence: [evidence[0]] }] }), null)
  assert.equal(parse({ risks: [{ ...risk, evidence: [evidence[0], { key: "C2", quote: "after delivery." }] }] }), null)
  assert.equal(parse({ edits: [...edits, edits[1]] }), null)
  assert.equal(parse({}, { ...data, documents: documents.slice(0, 1) }), null)
  assert.equal(parse({}, { ...data, current: { ...current, kind: "hypothetical" } }), null)
  assert.equal(parse({}, { ...data, passages: [passages[0], { ...passages[1], number: "2" }] }), null)
})
