// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { parseTestAssessment, testPayload } from "../../../src/server/contract-test-evidence.ts"

const definition = { title: "Private finance plan", role: "supplier", expectation: "Be paid promptly",
  facts: [{ party: "company", kind: "confirmed", text: "We pay our suppliers monthly.", source: "Bank statement" },
    { party: "client", kind: "unknown", text: "Client may require additional checks.", source: "" }] }
const passage = (id, wording, number, to) => ({
  key: "private-id-" + id, contract: "Customer name", revision: 3, number, title: "Terms",
  text: wording, href: "/private/" + id + "?revision=3", links: to ? [{ to: "private-id-" + to, type: "obligation" }] : [],
})
const anchor = passage(1, "Invoices follow the schedule.", "3.2", 2)
const sooner = passage(2, "Payment within 14 days.", "1")
const later = { ...passage(2, "Payment within 45 days.", "1"), revision: 4 }
const versions = { before: [anchor, sooner], after: [anchor, later] }
const finding = {
  change: "weaker", reason: "The payment period has increased.", company: "We finance the intervening costs.",
  client: "The client can defer payment.", next: "Negotiate an advance.",
  evidence: [{ side: "before", key: "C2", quote: sooner.text }, { side: "after", key: "C2", quote: later.text }],
}
const response = (...findings) => JSON.stringify({ summary: "Payment may be delayed.", findings })
const read = (f, pair = versions) => parseTestAssessment(response(f), definition, pair)

test("REV-016 distinguishes the supplier from our company when we are the client", () => {
  const buyer = { ...definition, role: "client" }
  const { client, company, ...terms } = finding
  const result = parseTestAssessment(response({ ...terms, change: "stronger", supplier: company, company: client }), buyer, versions)
  assert.equal(result.findings[0].company, client)
  assert.equal(result.findings[0].counterparty, company)
  assert.equal(parseTestAssessment(response(finding), buyer, versions), null)
})

test("REV-016 sends the same classified facts for both versions and aliases repeated clauses across documents", () => {
  const body = testPayload(definition, versions)
  assert.doesNotMatch(body, /private|Customer name|Bank statement|source|finance plan/i)
  const payload = JSON.parse(body)
  assert.equal(payload.before[0].links[0].to, payload.after[1].key)
  assert.equal(payload.after[1].document, "D2")
  assert.equal(payload.facts[1].kind, "unknown")
  const result = parseTestAssessment(response({ ...finding, change: "unclear", evidence: [] }, finding), definition, versions)
  assert(result.conditional)
  assert.equal(result.findings[0].change, "weaker")
  assert.equal(result.findings[0].evidence[1].key, later.key)
  assert.equal(result.findings[0].evidence[1].side, "after")
})

test("REV-016 rejects a loss based only on new facts, renumbering, repeated quotes or unrelated evidence", () => {
  const same = { ...sooner, revision: 8, number: "2" }
  const repeated = { ...later, text: later.text + " " + later.text }
  const both = { ...finding, evidence: [finding.evidence[0], { ...finding.evidence[1], quote: sooner.text }] }
  assert.equal(read(both, { ...versions, after: [anchor, same] }), null)
  assert.equal(read(finding, { ...versions, after: [anchor, repeated] }), null)
  assert.equal(read({ ...finding, evidence: ["before", "after"].map(side => ({ side, key: "C1", quote: anchor.text })) }), null)
  for (const patch of [{ evidence: [] }, { evidence: finding.evidence.slice(1) }, { change: "approved" },
    { next: "https://example.test/" }, { extra: "no" }, { evidence: [...finding.evidence, { ...finding.evidence[0], key: "C9" }] }]) {
    assert.equal(read({ ...finding, ...patch }), null)
  }
  assert.equal(parseTestAssessment(response(finding).replace('{"summary"', '{"summary":"X","summary"'), definition, versions), null)
})

test("REV-016 accepts a supported lost branch and labels hypothetical checks as conditional", () => {
  const detached = { ...anchor, links: [], text: "Payment at the buyer’s discretion." }
  const loss = { ...finding, evidence: [finding.evidence[0], { side: "after", key: "C1", quote: detached.text }] }
  const result = parseTestAssessment(response(loss), { ...definition,
    facts: [{ ...definition.facts[0], kind: "hypothetical" }] }, { ...versions, after: [detached] })
  assert(result.conditional)
  assert.equal(result.findings[0].evidence[0].key, sooner.key)
})
