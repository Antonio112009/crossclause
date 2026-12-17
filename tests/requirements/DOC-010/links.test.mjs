// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import test from "node:test"
import { clientDraftFromEditor, excerpt, moveClause, readDraft, referenceWording, referenceWordingLimit, remapDraftAnchors, removeClause } from "../../../src/lib/contract.ts"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("DOC-010 a labelled link retains its wording through storage, numbering changes and an independent copy", () => {
  const draft = structuredClone(readDraft(null))
  draft.clauses.services.content[0].content = [
    { type: "reference", attrs: { target: "definitions", wording: " SLA " } },
    { type: "text", text: " under " }, { type: "reference", attrs: { target: "definitions" } },
  ]
  const stored = readDraft(JSON.stringify({ version: 3, ...draft }))
  assert.deepEqual(stored.clauses.services.content[0].content[0].attrs, { target: "definitions", wording: "SLA" })
  const moved = moveClause(stored, "definitions", 1)
  assert.equal(excerpt(moved.clauses.services, moved.order), "SLA under Clause 2")
  const ids = new Map(moved.order.map(id => [id, `clause-${randomUUID()}`]))
  const copy = remapDraftAnchors(moved, id => ids.get(id))
  assert.deepEqual(clientDraftFromEditor(copy, { title: "Synthetic terms", supplier: "", client: "" }).clauses[0].paragraphs[0]
    .filter(run => run.kind === "reference"), [
    { kind: "reference", label: "SLA", target: ids.get("definitions") },
    { kind: "reference", label: "Clause 2", target: ids.get("definitions") },
  ])
  const removed = removeClause(stored, "definitions")
  assert.equal(excerpt(removed.clauses.services, removed.order), "Unresolved reference under Unresolved reference")
  assert.equal(referenceWording("line\nbreak"), undefined)
  assert.equal(referenceWording("a".repeat(referenceWordingLimit + 1)), undefined)
})

test("DOC-010 an editor can create labelled and numbered links that keep their destinations in Word", () =>
  runBrowserFixture("tests/requirements/DOC-010/links-browser.mjs"))
