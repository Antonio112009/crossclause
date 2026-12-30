// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { crc32, deflateRawSync } from "node:zlib"
import { writeDraftDocx } from "../../../src/lib/docx.ts"
import { readReturnFile } from "../../../src/lib/negotiation-file.ts"

// Minimal synthetic Word package with only the part read by the importer.
function word(body, { method = 8, declared, broken = false, dtd = "" } = {}) {
  const xml = Buffer.from(dtd + '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
    "<w:body>" + body + "</w:body></w:document>")
  const name = Buffer.from("word/document.xml")
  const data = method === 8 ? deflateRawSync(xml) : xml
  const part = Buffer.alloc(30)
  part.writeUInt32LE(0x04034b50)
  part.writeUInt16LE(method, 8)
  part.writeUInt32LE(broken ? 0 : crc32(xml), 14)
  part.writeUInt32LE(data.length, 18)
  part.writeUInt32LE(declared ?? xml.length, 22)
  part.writeUInt16LE(name.length, 26)
  const directory = Buffer.alloc(46)
  directory.writeUInt32LE(0x02014b50)
  part.copy(directory, 6, 4)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50)
  end.writeUInt16LE(1, 8)
  end.writeUInt16LE(1, 10)
  end.writeUInt32LE(directory.length + name.length, 12)
  end.writeUInt32LE(part.length + name.length + data.length, 16)
  return new File([part, name, data, directory, name, end], "client.docx")
}

const run = text => "<w:r><w:t>" + text + "</w:t></w:r>"
const paragraph = text => "<w:p>" + run(text) + "</w:p>"

test("NEG-001 a Crossclause Word return keeps numbered headings, paragraph boundaries and punctuation", async () => {
  const blob = await writeDraftDocx({
    title: "Service terms", supplier: "Provider", client: "Customer",
    clauses: ["Payment", "Liability"].map((heading, i) => ({
      id: heading.toLowerCase(), heading: (i + 1) + ". " + heading,
      blocks: [{ kind: "paragraph", content: [{ kind: "text", marks: [], text: i ? "£8,000 & costs." : "Within 14 days." }] }],
    })),
  })
  const { text } = await readReturnFile(new File([blob], "returned.DOCX"))
  assert.equal(text, "Draft\nService terms\nProvider and Customer\n1. Payment\nWithin 14 days.\n2. Liability\n£8,000 & costs.")
})

test("NEG-001 final Word wording excludes tracked deletions, move sources, comments, fields and hidden text", async () => {
  const source = word(paragraph("1. Payment") + "<w:p>" +
    '<w:pPr><w:tabs><w:tab w:val="left"/></w:tabs></w:pPr>' +
    '<w:moveFrom w:author="Private">' + run("Original") + "</w:moveFrom>" +
    run("Pay within ") + "<w:del><w:r><w:delText>14</w:delText></w:r></w:del>" +
    '<w:ins w:author="Private">' + run("45") + "</w:ins>" +
    '<w:moveTo w:author="Private">' + run(" days.") + "</w:moveTo>" +
    '<w:commentRangeStart w:id="3"/><w:r><w:commentReference w:id="3"/></w:r>' +
    '<w:fldSimple w:instr="AUTHOR">' + run("Private author") + "</w:fldSimple>" +
    '<w:r><w:fldChar w:fldCharType="begin"/><w:instrText>FILENAME</w:instrText></w:r>' +
    '<w:r><w:fldChar w:fldCharType="separate"/></w:r>' + run("Private file path") +
    '<w:r><w:fldChar w:fldCharType="end"/></w:r>' +
    "<w:r><w:rPr><w:vanish/></w:rPr><w:t>Hidden wording</w:t></w:r></w:p>" +
    "<w:tbl><w:tr><w:trPr><w:del/></w:trPr><w:tc>" + paragraph("Deleted row") + "</w:tc></w:tr></w:tbl>")
  const { text, warnings } = await readReturnFile(source)
  assert.equal(text, "1. Payment\nPay within 45 days.")
  assert.deepEqual(warnings.sort(), ["comments", "layout", "tracked", "unsupported"])
})

test("NEG-001 bound expansion, reject unsafe or corrupt XML archives and permit an uncompressed retry", async () => {
  const text = paragraph("Final")
  for (const source of [
    word(text, { dtd: '<!DOCTYPE doc [<!ENTITY x SYSTEM "https://example.test/">]>' }),
    word('<w:p><w:r><w:fldChar w:fldCharType="begin"/></w:r></w:p>'),
    word("<w:p>"), word(text, { broken: true }), word(text, { declared: 40 }),
    word(text, { method: 98 }), new File(["Invalid archive"], "broken.docx"),
    new File(["Broken PDF"], "broken.pdf"),
  ]) await assert.rejects(readReturnFile(source), { message: "invalid" })
  await assert.rejects(readReturnFile(word(text, { declared: 5_000_000 })), { message: "size" })
  await assert.rejects(readReturnFile(word("<w:del>" + text + "</w:del>")), { message: "empty" })
  assert.equal((await readReturnFile(word(text, { method: 0 }))).text, "Final")
})

test("NEG-001 normalise UTF-8 line endings, keep literal text and refuse unsupported, empty, binary or oversized files", async () => {
  const file = content => new File([content], "terms.txt")
  assert.deepEqual(await readReturnFile(file("\ufeffFee: £20\r\n<draft>\rПодпись")), {
    text: "Fee: £20\n<draft>\nПодпись", warnings: [],
  })
  await assert.rejects(readReturnFile(new File(["x"], "terms.docm")), { message: "unsupported" })
  await assert.rejects(readReturnFile(file(" \n")), { message: "empty" })
  await assert.rejects(readReturnFile(file("\0abc")), { message: "invalid" })
  await assert.rejects(readReturnFile(file(new Uint8Array([0xff]))), { message: "invalid" })
  await assert.rejects(readReturnFile(file(new Uint8Array(10 * 1024 * 1024 + 1))), { message: "size" })
  await assert.rejects(readReturnFile(file("A".repeat(120001))), { message: "size" })
})
