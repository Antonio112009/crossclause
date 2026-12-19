// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { letterheadPrintMarginWidths, plainLetterhead } from "../../../src/lib/letterheads.ts"
import { renderPrintDocument } from "../../../src/lib/print-document.ts"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("TPL-008 margin measurements use the same print boxes and reserve room for the page count", () => {
  const style = { ...plainLetterhead, margin: 35, runningHeader: "A header", footer: "A footer" }
  const widths = letterheadPrintMarginWidths(style)
  assert.deepEqual(widths, { runningHeader: 140, footer: 115 })
  assert.equal(letterheadPrintMarginWidths({ ...style, paper: "letter" }).runningHeader, 145.9)
  const html = renderPrintDocument({ title: "Test layout", supplier: "", client: "", clauses: [] }, style)
  assert.match(html, /@top-left \{ content: "A header"; width: 140mm;/)
  assert.match(html, /@bottom-left \{ content: "A footer"; width: 115mm;/)
  assert.match(html, /@bottom-right \{ content: counter\(page\)/)
})

test("TPL-008 overlong margin lines are flagged in live, compared and pinned client previews", () =>
  runBrowserFixture("tests/requirements/TPL-008/margin-warnings-browser.mjs"))
