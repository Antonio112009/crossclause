// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import assert from "node:assert/strict"
import { getSchema } from "@tiptap/core"
import {
  clauseAt, clauses, clauseStart, draftFromEditor, editorDocument, extensions, readDraft, sample,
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
  assert.deepEqual(JSON.parse(JSON.stringify(draftFromEditor(document))), saved)
})

test("UX-006 each outline anchor points at the first editable position in its clause", () => {
  const document = schema.nodeFromJSON(editorDocument(sample))
  for (const {id} of clauses) {
    const position = document.resolve(clauseStart(document, id))
    assert.equal(clauseAt(position), id)
    assert.equal(position.parent.type.name, "paragraph")
    assert.equal(position.parentOffset, 0)
  }
})

test("DOC-002 the fixture rejects missing or duplicated clause anchors", () => {
  const missing = editorDocument(sample)
  missing.content.pop()
  assert.throws(() => draftFromEditor(schema.nodeFromJSON(missing)), /Invalid clause structure/)
  const duplicate = editorDocument(sample)
  duplicate.content[1].attrs.id = duplicate.content[0].attrs.id
  assert.throws(() => draftFromEditor(schema.nodeFromJSON(duplicate)), /Invalid clause structure/)
})
