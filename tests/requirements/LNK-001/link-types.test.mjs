// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import test from "node:test"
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

test("LNK-001 different relationships between the same clauses remain visible after saving in Chromium", () =>
  runBrowserFixture("tests/requirements/LNK-001/link-types-browser.mjs"))
