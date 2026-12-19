// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import test from "node:test"
import { moveClauseBranch } from "../../../src/lib/clause-hierarchy.ts"
import { clientDraftFromEditor, readDraft, referenceRelationships, remapDraftAnchors } from "../../../src/lib/contract.ts"
import { numberedClauseMentions } from "../../../src/lib/numbered-clause-mentions.ts"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("LNK-001 an explicit relationship survives copying and remains outside the client draft", () => {
  const draft = structuredClone(readDraft(null))
  const payment = draft.clauses.payment
  const reference = payment.content[0].content.find(node => node.type === "reference")
  reference.attrs.relationship = "precedence"
  const ids = new Map(draft.order.map(id => [id, "clause-" + randomUUID()]))
  const copy = remapDraftAnchors(draft, id => ids.get(id))
  assert.deepEqual(referenceRelationships(copy.clauses[ids.get("payment")]).get(ids.get("acceptance")), new Set(["precedence"]))
  const exported = clientDraftFromEditor(copy, { title: "Synthetic terms", supplier: "", client: "" })
  assert.equal(JSON.stringify(exported).includes("precedence"), false)
})

test("LNK-001 plain mentions follow the displayed numbers without creating dependency links", () => {
  const draft = structuredClone(readDraft(null))
  draft.clauses.services.content = [{ type: "paragraph", content: [
    { type: "text", text: "See " },
    { type: "text", text: "Clause ", marks: [{ type: "bold" }] },
    { type: "text", text: "4. Also consider clause 3(a), clause 5 through 6, clause 3.2 and clause 200." },
    { type: "reference", attrs: { target: "termination", wording: "clause 6" } },
  ] }]
  assert.deepEqual(numberedClauseMentions(draft, "services"), ["payment"])
  const moved = { ...draft, order: ["payment", "services", "acceptance", "definitions", "confidentiality", "termination"] }
  assert.deepEqual(numberedClauseMentions(moved, "services"), ["definitions"])
  assert.deepEqual([...referenceRelationships(moved.clauses.services).keys()], ["termination"])
})

test("LNK-001 subclause mentions use a complete number and follow the displayed hierarchy", () => {
  const draft = structuredClone(readDraft(null))
  draft.clauses.services.attrs = { parent: "definitions" }
  draft.clauses.acceptance.attrs = { parent: "services" }
  draft.clauses.payment.content = [{ type: "paragraph", content: [
    { type: "text", text: "See Clause " },
    { type: "text", text: "1.1.", marks: [{ type: "italic" }] },
    { type: "text", text: "1. Also clause 1.1.1 and clause 2.1.1 of this Agreement." },
    { type: "reference", attrs: { target: "termination", wording: "clause 4" } },
  ] }]
  const before = structuredClone(draft)
  assert.deepEqual(numberedClauseMentions(draft, "payment"), ["acceptance"])
  const moved = moveClauseBranch(draft, "definitions", 1)
  assert.deepEqual(numberedClauseMentions(moved, "payment"), ["acceptance"])
  assert.deepEqual([...referenceRelationships(moved.clauses.payment).keys()], ["termination"])
  assert.deepEqual(draft, before)
})

test("LNK-001 ranges, qualifiers and malformed numbers do not fall back to a real clause", () => {
  const draft = structuredClone(readDraft(null))
  draft.clauses.services.attrs = { parent: "definitions" }
  draft.clauses.acceptance.attrs = { parent: "services" }
  const unsupported = [
    "clause 1.1 to clause 1.1.1", "clause 1.1–clause 1.1.1", "clause 1.1‑clause 1.1.1", "clause 1.1(a) through clause 1.1.1",
    "clause 1.1 to clause 1.1.1 to clause 1", "clause 1.1 and 1.1.1", "clause 1.1, 1.1.1",
    "clause 1.1(a)", "clause 1.1(a)(ii)", "clause 1.1.9", "clause 1.01", "clause 1.1.0", "clause 1.1.1a",
    "clause 1..1", "clause 1 .1", "clause 1.1/1", "clause 1.1 of Schedule 2", "clause 1.1 in Annex 2",
    "clause 1.1 of the previous Agreement", "clause 1.1 of this Agreement’s Schedule 2",
  ]
  for (const text of unsupported) {
    draft.clauses.payment.content = [{ type: "paragraph", content: [{ type: "text", text }] }]
    assert.deepEqual(numberedClauseMentions(draft, "payment"), [], text)
  }
  draft.clauses.payment.content = [{ type: "paragraph", content: [
    { type: "text", text: "Apply clause 1.1 and clause 1.1.1." },
  ] }]
  assert.deepEqual(numberedClauseMentions(draft, "payment"), ["services", "acceptance"])
})

test("LNK-001 typed subclauses open the current and fixed destinations without editing either revision", () =>
  runBrowserFixture("tests/requirements/LNK-001/numbered-subclauses-browser.mjs"))

test("LNK-001 different relationships between the same clauses remain visible after saving in Chromium", () =>
  runBrowserFixture("tests/requirements/LNK-001/link-types-browser.mjs"))
