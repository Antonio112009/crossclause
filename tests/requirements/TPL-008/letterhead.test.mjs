// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { parseLetterhead, plainLetterhead } from "../../../src/lib/letterheads.ts"
import { renderPrintDocument } from "../../../src/lib/print-document.ts"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("TPL-008 letterhead values are bounded and enter client markup as literal text", () => {
  const values = { name: " Durable layout ", ...plainLetterhead, paper: "letter", margin: "27",
    typeface: "sans", colour: "#1E4F71", heading: "Company <Sales> & partners", footer: 'Company </style> & "partners"' }
  const parsed = parseLetterhead(values)
  assert.deepEqual(parsed, { ...values, name: "Durable layout", margin: 27, colour: "#1e4f71" })
  for (const change of [{ paper: "custom" }, { margin: "28.1" }, { margin: 8 }, { typeface: "external" },
    { colour: "#ffffff" }, { colour: "#151515\n" }, { colour: "</style>" }, { heading: "First\nSecond" }, { footer: "a".repeat(65) }, { footer: "First\u2028Second" }, { cover: "yes" }]) {
    assert.equal(parseLetterhead({ ...values, ...change }), null)
  }
  const rendered = renderPrintDocument({ title: "Test", supplier: "", client: "", clauses: [] }, parsed)
  assert.match(rendered, /size: 215\.9mm 279\.4mm; margin: 27mm/)
  assert.match(rendered, /Arial, "Liberation Sans", sans-serif/)
  assert.match(rendered, /h1, h2 \{ color: #1e4f71; \}/)
  assert.match(rendered, /Company &lt;Sales&gt; &amp; partners/)
  assert.match(rendered, /Company &lt;\/style&gt; &amp; &quot;partners&quot;/)
  assert.equal((rendered.match(/<\/style>/g) ?? []).length, 1)
  assert.match(rendered, /@bottom-left \{ content:/)
  assert.match(rendered, /<p>Draft<\/p>/)
  assert(!rendered.includes("Durable layout"))
})

test("TPL-008 an owner previews and versions letterheads with isolation and conflict checks", () =>
  runBrowserFixture("tests/requirements/TPL-008/letterhead-browser.mjs"))
