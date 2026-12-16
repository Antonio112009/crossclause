// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import assert from "node:assert/strict"
import { getSchema } from "@tiptap/core"
import {
  addClause, clauseAt, clauses, clauseStart, draftFromEditor, editorDocument, extensions, initialOrder, moveClause, readDraft, removeClause, sample, targetLabel,
} from "../../src/lib/contract.ts"

const schema = getSchema(extensions)

test("DOC-003 previous-format drafts preserve paragraphs, marks and references on round-trip", () => {
  const saved = structuredClone(sample)
  saved.services.content.push({
    type: "paragraph",
    content: [{ type: "text", text: "Previously saved paragraph", marks: [{ type: "bold" }] }],
  })
  const restored = readDraft(JSON.stringify({version: 1, clauses: saved}))
  const document = schema.nodeFromJSON(editorDocument(restored))
  document.check()
  assert.deepEqual(JSON.parse(JSON.stringify(draftFromEditor(document))), { order: initialOrder, clauses: saved })
})

test("UX-006 each outline anchor points at the first editable position in its clause", () => {
  const document = schema.nodeFromJSON(editorDocument({ order: initialOrder, clauses: sample }))
  for (const {id} of clauses) {
    const position = document.resolve(clauseStart(document, id))
    assert.equal(clauseAt(position), id)
    assert.equal(position.parent.type.name, "paragraph")
    assert.equal(position.parentOffset, 0)
  }
})

test("DOC-002 the fixture rejects empty documents and duplicated clause anchors", () => {
  const missing = editorDocument({ order: initialOrder, clauses: sample })
  missing.content.length = 0
  assert.throws(() => draftFromEditor(schema.nodeFromJSON(missing)), /Invalid clause structure/)
  const duplicate = editorDocument({ order: initialOrder, clauses: sample })
  duplicate.content[1].attrs.id = duplicate.content[0].attrs.id
  assert.throws(() => draftFromEditor(schema.nodeFromJSON(duplicate)), /Invalid clause structure/)
})

test("DOC-002 swapping clauses changes the projection and retains reference identity", () => {
  const draft = { order: initialOrder, clauses: sample }
  assert.equal(moveClause(draft, "definitions", -1), undefined)
  assert.equal(moveClause(draft, "termination", 1), undefined)
  const moved = moveClause(draft, "acceptance", -1)
  assert(moved)
  assert.equal(targetLabel("acceptance", moved.order), "Clause 2")
  const projected = editorDocument(moved)
  assert.equal(projected.content[1].attrs.id, "acceptance")
  const inlineRef = projected.content[3].content[0].content.find(node => node.type === "reference")
  assert.deepEqual(inlineRef.attrs, { target: "acceptance", label: "Clause 2", unresolved: false })
  const restored = readDraft(JSON.stringify({version: 2, ...moved}))
  assert.deepEqual(restored.order, moved.order)
  assert.equal(restored.clauses.payment.content[0].content.find(node => node.type === "reference").attrs.target,
    "acceptance")
  assert.throws(() => readDraft(JSON.stringify({version: 2, ...moved, order: [...moved.order].reverse().slice(1)})),
    /Invalid clause order/)
})

test("DOC-002 inserting a titled clause preserves stable targets across save and reopening", () => {
  const draft = { order: initialOrder, clauses: sample }
  const id = "clause-43bb85dd-4f69-4f09-aa47-377a63c0763e"
  assert.equal(addClause(draft, "services", id, "   "), undefined)
  const updated = addClause(draft, "services", id, "  Subcontracting ")
  assert(updated)
  assert.equal(updated.order[2], id)
  assert.equal(updated.order[3], "acceptance")
  assert.equal(targetLabel("acceptance", updated.order), "Clause 4")
  assert.equal(addClause(updated, "services", id, "Duplicate identifier"), undefined)
  const restored = readDraft(JSON.stringify({version: 3, ...updated}))
  assert.equal(restored.clauses[id].attrs.title, "Subcontracting")
  assert.equal(restored.clauses.payment.content[0].content.find(node => node.type === "reference").attrs.target,
    "acceptance")
})

test("DOC-002 removal preserves unresolved reference identities and the remaining clause", () => {
  const draft = { order: initialOrder, clauses: sample }
  const removed = removeClause(draft, "acceptance")
  assert(removed)
  const restored = readDraft(JSON.stringify({version: 3, ...removed}))
  assert.equal(restored.order.includes("acceptance"), false)
  const node = editorDocument(restored).content.find(clause => clause.attrs.id === "payment")
  const ref = node.content[0].content.find(content => content.type === "reference")
  assert.deepEqual(ref.attrs, {target: "acceptance", label: "Unresolved reference", unresolved: true})
  assert.equal(targetLabel("business-day", removeClause(draft, "definitions").order), "Unresolved reference")
  assert.equal(removeClause({ ...draft, order: ["definitions"] }, "definitions"), undefined)
})
