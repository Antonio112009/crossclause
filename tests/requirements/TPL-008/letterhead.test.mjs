// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { execFileSync } from "node:child_process"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { writeDraftDocx } from "../../../src/lib/docx.ts"
import { parseLetterhead, plainLetterhead } from "../../../src/lib/letterheads.ts"
import { renderPrintDocument } from "../../../src/lib/print-document.ts"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("TPL-008 letterhead values are bounded and enter client markup as literal text", () => {
  const values = { name: " Durable layout ", ...plainLetterhead, paper: "letter", margin: "27",
    typeface: "sans", colour: "#1E4F71", heading: "Company <Sales> & partners",
    footer: 'Company </style> & "partners"', runningHeader: 'Draft </style> & "partners"' }
  const parsed = parseLetterhead(values)
  assert.deepEqual(parsed, { ...values, name: "Durable layout", margin: 27, colour: "#1e4f71" })
  for (const change of [{ paper: "custom" }, { margin: "28.1" }, { margin: 8 }, { typeface: "external" },
    { colour: "#ffffff" }, { colour: "#151515\n" }, { colour: "</style>" }, { heading: "First\nSecond" }, { footer: "a".repeat(65) }, { footer: "First\u2028Second" }, { cover: "yes" }]) {
    assert.equal(parseLetterhead({ ...values, ...change }), null)
  }
  for (const runningHeader of ["a".repeat(65), "First\u2028Second", "First\rSecond", "First\u0085Second", 42]) {
    assert.equal(parseLetterhead({ ...values, runningHeader }), null)
  }
  assert.equal(parseLetterhead({ ...values, runningHeader: "  " })?.runningHeader, undefined)
  assert.equal(parseLetterhead({ ...values, runningHeader: undefined })?.runningHeader, undefined)
  const rendered = renderPrintDocument({ title: "Test", supplier: "", client: "", clauses: [] }, parsed)
  assert.match(rendered, /size: 215\.9mm 279\.4mm; margin: 27mm/)
  assert.match(rendered, /Arial, "Liberation Sans", sans-serif/)
  assert.match(rendered, /h1, h2, h3, h4, h5, h6 \{ color: #1e4f71; \}/)
  assert.match(rendered, /Company &lt;Sales&gt; &amp; partners/)
  assert.match(rendered, /Company &lt;\/style&gt; &amp; &quot;partners&quot;/)
  assert.equal((rendered.match(/<\/style>/g) ?? []).length, 1)
  assert.match(rendered, /@bottom-left \{ content:/)
  assert.match(rendered, /@top-left \{ content: "Draft .*; color: #1e4f71; font: 8pt Arial/)
  assert.match(rendered, /@page :first \{ @top-left \{ content: none; \} \}/)
  assert.doesNotMatch(renderPrintDocument({ title: "Test", supplier: "", client: "", clauses: [] }), /@top-left/)
  assert.match(rendered, /<p>Draft<\/p>/)
  assert(!rendered.includes("Durable layout"))
})

test("TPL-008 the Word first page omits the running header and retains its watermark, footer and counter", async () => {
  const directory = await mkdtemp(join(tmpdir(), "crossclause-letterhead-header-"))
  try {
    const filename = join(directory, "synthetic.docx")
    const style = { ...plainLetterhead, typeface: "sans", colour: "#1e4f71", heading: "First page mark",
      runningHeader: "Synthetic & Partners", footer: "Repeated footer", watermark: "confidential" }
    const docx = await writeDraftDocx({ title: "Test", supplier: "", client: "", clauses: [] }, style)
    await writeFile(filename, Buffer.from(await docx.arrayBuffer()))
    const part = name => execFileSync("unzip", ["-p", filename, "word/" + name], { encoding: "utf8" })
    const document = part("document.xml")
    const relations = part("_rels/document.xml.rels")
    const pagePart = (kind, page) => {
      const id = document.match(new RegExp(`<w:${kind}Reference w:type="${page}" r:id="([^"]+)"`))?.[1]
      assert(id, `${kind} on ${page}`)
      const target = relations.match(new RegExp(`<Relationship(?=[^>]* Id="${id}")(?=[^>]* Target="([^"]+)")[^>]*>`))?.[1]
      assert(target, id)
      return part(target)
    }
    assert.match(document, /<w:titlePg\b/)
    assert.match(document, /First page mark/)
    const first = pagePart("header", "first")
    const running = pagePart("header", "default")
    assert.doesNotMatch(first, /Synthetic/)
    assert.match(running, /Synthetic &amp; Partners/)
    assert.match(running, /w:ascii="Arial"/)
    assert.match(running, /w:color w:val="1E4F71"/)
    for (const header of [first, running]) assert.match(header, /CONFIDENTIAL/)
    for (const page of ["first", "default"]) {
      const footer = pagePart("footer", page)
      for (const value of ["Repeated footer", "PAGE", "NUMPAGES"]) assert(footer.includes(value), value)
    }
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test("TPL-008 an owner previews and versions letterheads with isolation and conflict checks", () =>
  runBrowserFixture("tests/requirements/TPL-008/letterhead-browser.mjs"))
