// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import test from "node:test"
import { readDraft, removeClause } from "../../../src/lib/contract.ts"
import { currentReferenceWording, destinationChanges, needsReview, referenceVariable, renumberedIncoming, reviewedWording,
  storedReferences } from "../../../src/lib/contract-references.ts"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("LNK-011 replaces the clause number and leaves other numbers in the wording", () => {
  assert.equal(currentReferenceWording("clause 4.1 of MSA 4.1", "4.1", "5.2"), "clause 5.2 of MSA 4.1")
  assert.equal(currentReferenceWording("SOW 1, clause 1", "1", "3"), "SOW 1, clause 3")
  assert.equal(currentReferenceWording("пункт 4 договора «Услуги 4»", "4", "2"), "пункт 2 договора «Услуги 4»")
  assert.equal(currentReferenceWording("see 4.1 below", "4.1", "4.2"), "see 4.2 below")
  assert.equal(currentReferenceWording("item 14.1 or 4.10", "4.1", "4.2"), "item 14.1 or 4.10")
  assert.equal(currentReferenceWording("4 of agreement 4", "4", "5"), "4 of agreement 4")
  assert.equal(currentReferenceWording("paragraph 3 of Schedule 1", "4.1", "4.2"), "paragraph 3 of Schedule 1")
  assert.equal(currentReferenceWording("section 2 and clause 4", "4", "5"), "section 2 and clause 5")
  assert.equal(currentReferenceWording("the liability cap", "4", "5"), "the liability cap")
  assert.equal(currentReferenceWording("clause 4", "4", null), "clause 4")
})

test("LNK-011 names what changed in the destination clause", () => {
  const confirmed = readDraft(null)
  assert.deepEqual(destinationChanges(confirmed, confirmed, "payment"), [])
  const moved = { ...confirmed, order: ["payment", ...confirmed.order.filter(id => id !== "payment")] }
  assert.deepEqual(destinationChanges(confirmed, moved, "payment"), ["number"])
  const reworded = structuredClone(confirmed)
  reworded.clauses.payment.content[0].content[0].text = "The Client pays within 60 days of "
  assert.deepEqual(destinationChanges(confirmed, reworded, "payment"), ["wording"])
  const renamed = structuredClone(confirmed)
  renamed.clauses.payment.attrs = { ...renamed.clauses.payment.attrs, title: "Charges" }
  assert.deepEqual(destinationChanges(confirmed, renamed, "payment"), ["heading"])
  assert.deepEqual(destinationChanges(confirmed, removeClause(confirmed, "payment"), "payment"), ["removed"])
  assert.deepEqual(renumberedIncoming([{ clause: "payment" }, { clause: confirmed.order.at(-1) }], confirmed.order, moved.order)
    .map(item => item.clause), confirmed.order.at(-1) === "payment" ? ["payment", "payment"] : ["payment"])
})

test("LNK-011 finds only known links and marks an old number after a restore", () => {
  const [id, other] = [randomUUID(), randomUUID()]
  const variable = (key, wording) => ({ type: "textVariable", attrs: referenceVariable(key, wording) })
  const body = { type: "doc", content: [{ type: "paragraph", content: [variable(id, "clause 4 of MSA"), variable(other, "ACME")] }] }
  assert.deepEqual([...storedReferences(body, new Set([id]))], [[id, "clause 4 of MSA"]])
  const reference = { id, available: true, confirmedNumber: "5", number: "5", confirmedWording: "clause 5 of MSA", changes: [] }
  assert.equal(needsReview(reference, "clause 5 of MSA"), false)
  assert.equal(needsReview(reference, "clause 4 of MSA"), true)
  assert.equal(reviewedWording(reference, "clause 4 of MSA"), "clause 5 of MSA")
  assert.equal(needsReview({ ...reference, confirmedWording: "paragraph 3 of Schedule 1" }, "paragraph 3 of Schedule 1"), false)
  assert.equal(needsReview({ ...reference, number: "6", confirmedNumber: null, confirmedWording: null }, "clause 5 of MSA"), false)
  assert.equal(needsReview({ id, available: false }, "clause 4 of MSA"), false)
})

test("LNK-011 links two contracts, reviews a move and respects revoked access in Chromium", () =>
  runBrowserFixture("tests/requirements/LNK-011/references-browser.mjs"))
