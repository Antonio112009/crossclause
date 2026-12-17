// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import {
  clientDraftFromEditor, initialOrder, moveClause, removeClause, sample, sampleAgreement,
} from "../../src/lib/contract.ts"
import { writeDraftDocx } from "../../src/lib/docx.ts"

function fixture() {
  return { order: [...initialOrder], clauses: structuredClone(sample) }
}

async function unpack(t, draft) {
  const blob = await writeDraftDocx(draft)
  assert.equal(blob.type, "application/vnd.openxmlformats-officedocument.wordprocessingml.document")
  const dir = await mkdtemp(join(tmpdir(), "crossclause-docx-"))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = join(dir, "draft.docx")
  await writeFile(file, Buffer.from(await blob.arrayBuffer()))
  execFileSync("unzip", ["-tq", file])
  const entries = execFileSync("unzip", ["-Z1", file], { encoding: "utf8" }).trimEnd().split("\n")
  const read = entry => execFileSync("unzip", ["-p", file, entry.replaceAll("[", "[[]")], { encoding: "utf8" })
  return { entries, read }
}

test("DOC-006 Word export uses editable headings, current numbering and the public snapshot only", async t => {
  const draft = moveClause(fixture(), "acceptance", -1)
  draft.internalNotes = "PRIVATE-NOTES-93"
  draft.clauses.payment.attrs = { findings: "PRIVATE-FINDING-42" }
  draft.clauses.services.content.push({ type: "paragraph", content: [
    { type: "text", text: "Updated price £50 & VAT", marks: [{ type: "bold" }, { type: "italic" }] },
    { type: "hardBreak" },
    { type: "text", text: "Until 1 January" },
  ] })
  const copy = clientDraftFromEditor(draft, { ...sampleAgreement, history: "PRIVATE-HISTORY-11" })
  draft.clauses.services.content[1].content[0].text = "Changed after capture"
  const { entries, read } = await unpack(t, copy)
  const xml = read("word/document.xml")
  assert.match(xml, /<w:t[^>]*>Draft<\/w:t>/)
  assert.match(xml, /<w:pStyle w:val="Heading1"\/>/)
  assert.match(xml, /<w:bookmarkStart[^>]*w:name="cc_acceptance"/)
  assert.match(xml, /<w:t[^>]*>2\. Delivery and acceptance<\/w:t>/)
  assert.match(xml, /<w:hyperlink[^>]*w:anchor="cc_acceptance"[^>]*>.*?<w:t[^>]*>Clause 2<\/w:t>/)
  assert.match(xml, /<w:hyperlink[^>]*w:anchor="cc_definitions"[^>]*>.*?<w:t[^>]*>Business Day<\/w:t>/)
  assert.match(xml, /<w:b\/>.*?<w:i\/>.*?<w:t[^>]*>Updated price £50 &amp; VAT<\/w:t>/)
  assert.match(xml, /<w:br\/>.*?<w:t[^>]*>Until 1 January<\/w:t>/)
  assert.doesNotMatch(xml, /Changed after capture/)
  assert.ok(!entries.some(entry => /comments|customXml/i.test(entry)))
  for (const entry of entries.filter(entry => /\.(xml|rels)$/.test(entry))) {
    assert.doesNotMatch(read(entry), /PRIVATE-|TargetMode="External"/)
  }
})

test("DOC-010 unresolved targets remain visible without orphan Word hyperlinks", async t => {
  const copy = clientDraftFromEditor(removeClause(fixture(), "acceptance"), sampleAgreement)
  const { read } = await unpack(t, copy)
  const xml = read("word/document.xml")
  assert.match(xml, /<w:t[^>]*>Unresolved reference<\/w:t>/)
  assert.doesNotMatch(xml, /cc_acceptance/)
})

test("DOC-006 invalid content fails before packing and the corrected draft can export", async t => {
  const draft = fixture()
  const paragraph = draft.clauses.services.content[0]
  const original = paragraph.content
  paragraph.content = [{ type: "internalNote", text: "PRIVATE-NOTE" }]
  assert.throws(() => clientDraftFromEditor(draft, sampleAgreement), /Unsupported contract content/)
  paragraph.content = [{ type: "text", text: "Broken \u0000 text" }]
  assert.throws(() => clientDraftFromEditor(draft, sampleAgreement), /character that cannot be exported/)
  paragraph.content = original
  const { read } = await unpack(t, clientDraftFromEditor(draft, sampleAgreement))
  assert.doesNotMatch(read("word/document.xml"), /PRIVATE-NOTE/)
})
