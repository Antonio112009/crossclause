// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import test from "node:test"
import { clientDraftFromEditor, editorDocument, excerpt, moveClause, readDraft, referenceWording, referenceWordingLimit, remapDraftAnchors, removeClause } from "../../../src/lib/contract.ts"
import { documentFootnotes } from "../../../src/lib/document-footnotes.ts"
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
  assert.deepEqual(clientDraftFromEditor(copy, { title: "Synthetic terms", supplier: "", client: "" }).clauses[0].blocks[0].content
    .filter(run => run.kind === "reference"), [
    { kind: "reference", label: "SLA", target: ids.get("definitions") },
    { kind: "reference", label: "Clause 2", target: ids.get("definitions") },
  ])
  const removed = removeClause(stored, "definitions")
  assert.equal(excerpt(removed.clauses.services, removed.order), "Unresolved reference under Unresolved reference")
  assert.equal(referenceWording("line\nbreak"), undefined)
  assert.equal(referenceWording("a".repeat(referenceWordingLimit + 1)), undefined)
})

test("DOC-010 footnote content is stable and its marker follows the document order", () => {
  const draft = structuredClone(readDraft(null))
  draft.clauses.definitions.content[0].content.push({ type: "footnote", attrs: { text: "Definition detail." } })
  draft.clauses.services.content[0].content.push({ type: "footnote", attrs: { text: "Service detail." } })
  const moved = moveClause(draft, "definitions", 1)
  assert.deepEqual(documentFootnotes(moved), ["Service detail.", "Definition detail."])
  const projected = editorDocument(moved)
  const first = projected.content[0].content[0].content.at(-1)
  assert.deepEqual(first, { type: "footnote", attrs: { text: "Service detail.", number: 1 } })
  moved.clauses.services.content[0].content.at(-1).attrs.number = 1
  const saved = readDraft(JSON.stringify({ version: 3, ...moved }))
  assert.deepEqual(saved.clauses.services.content[0].content.at(-1).attrs, { text: "Service detail." })
})

test("DOC-010 labelled links and numbered footnotes survive reordering and export to Word", () =>
  runBrowserFixture("tests/requirements/DOC-010/links-browser.mjs"))
