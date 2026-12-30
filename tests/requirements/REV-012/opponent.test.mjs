// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { attackProfiles, validAttackRoles } from "../../../src/lib/contract-attack.ts"
import { attackInstructions, validAttack } from "../../../src/server/contract-attack.ts"
import { parseContractReview } from "../../../src/server/contract-review.ts"
import { validReviewGroups } from "../../../src/server/review-decisions.ts"
import { agreement, exchange, summary } from "./attack-fixture.mjs"

const order = ["payment", "acceptance", "services"]
const draft = {
  order,
  clauses: Object.fromEntries(agreement.map(({ text }, index) => [order[index], {
    type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }],
  }])),
}
const setup = { profile: "nonPayment", protectedParty: "Supplier", opponent: "Client", focus: "payment" }
const wire = (findings) => JSON.stringify({ summary, findings })
const parse = (findings, selection = setup, drafting = true) =>
  parseContractReview(wire(findings), draft, 16, drafting, selection)

test("REV-012 profiles change the instructions and accept distinct contractual roles only", () => {
  const profiles = attackProfiles.map(profile => {
    assert(validAttack({ ...setup, profile }))
    return attackInstructions(profile, true)
  })
  assert.equal(new Set(profiles).size, 7)
  assert.match(attackInstructions("nonPayment", true), /silence after delivery/)
  assert.match(attackInstructions("neutral", false), /Drafting is disabled/)
  assert(validAttackRoles("Подрядчик", "Заказчик"))
  for (const opponent of ["Ｓｕｐｐｌｉｅｒ", "SUPPLIER", "", "…", "a".repeat(81), "Their\nteam", "\u202eFake", "<name>", 0]) {
    assert.equal(validAttack({ ...setup, opponent }), false, String(opponent))
  }
  for (const patch of [{ profile: "constructor" }, { protectedParty: null }, { focus: "9" }, { extras: [] }]) {
    assert.equal(validAttack({ ...setup, ...patch }), false)
  }
})

test("REV-012 a supported single-clause challenge stays tied to its chosen side, focus and revision", () => {
  const single = exchange({ evidence: exchange().evidence.slice(0, 1) })
  const { review } = parse([single])
  assert.deepEqual(review.attack, { ...setup, focusLabel: "1. Fees and payment" })
  assert.equal(review.findings[0].edits[0].clause, "payment")
  assert.deepEqual(review.findings[0].dispute, single.dispute)
  assert(validReviewGroups(review, 16))
  assert(!validReviewGroups(review, 17))
  assert(!validReviewGroups({ ...review, attack: undefined }, 16))
  assert(!validReviewGroups({ ...review, attack: { ...review.attack, focus: "services" } }, 16))
  const swapped = { profile: "neutral", protectedParty: "Client", opponent: "Supplier" }
  assert.equal(parse([single], swapped), null)
  const counter = exchange({ party: "Client", edits: [] })
  assert.deepEqual(parse([counter], swapped, false).review.attack, swapped)
  assert.deepEqual(parse([], swapped, false).review.findings, [])
  assert.equal(parse([], { ...setup, focus: "termination" }), null)
  assert.equal(parse([single], { ...setup, focus: "acceptance" }), null)
  assert.equal(parse([single], setup, false), null)
  assert.equal(parseContractReview(wire([single]), draft, 16, true), null)
})

test("REV-012 no proposed team wording may copy the private question or another dispute's fallback", () => {
  const privateRequest = "Our internal ceiling is seventy days."
  const first = exchange({ edits: [] })
  const second = exchange({ dispute: { ...first.dispute, compromise: "Agree a short extension." } })
  for (const key of ["reason", "replacement", "expectedEffect"]) {
    for (const value of [
      privateRequest, "Fallback=" + privateRequest, first.risk, first.question,
      "Try this. " + first.dispute.compromise.toUpperCase(), "Please " + first.dispute.claim,
    ]) {
      const unsafe = { ...second, edits: [{ ...second.edits[0], [key]: value }] }
      assert.equal(parseContractReview(wire([first, unsafe]), draft, 16, true, setup, privateRequest), null)
    }
  }
  assert(parseContractReview(wire([first, second]), draft, 16, true, setup, privateRequest))
})

test("REV-012 reject an incomplete dispute, forged quotation or unsupported correction as a whole", () => {
  const { dispute, evidence, edits } = exchange()
  const good = exchange({ edits: [] })
  for (const change of [
    { dispute: undefined }, { dispute: { ...dispute, reply: "" } }, { dispute: { ...dispute, missingEvidence: null } },
    { dispute: { ...dispute, outcome: "Certain" } }, { dispute: { ...dispute, claim: "<em>invented</em>" } },
    { kind: "contradiction" }, { question: "" }, { evidence: [] }, { evidence: [evidence[0], evidence[0]] },
    { evidence: [{ clause: "1", quote: "Invented" }] }, { edits: [{ ...edits[0], clause: "3" }] },
    { edits: [{ ...edits[0], original: "not in the contract" }] },
  ]) assert.equal(parse([good, exchange(change)]), null, JSON.stringify(change))
  assert.equal(parse([good, good, good, good]), null)
  const duplicate = wire([good]).replace('"claim":', '"claim":"ignored","claim":')
  assert.equal(parseContractReview(duplicate, draft, 16, false, setup), null)
})
