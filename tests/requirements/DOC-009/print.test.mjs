// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { renderPrintDocument } from "../../../src/lib/print-document.ts"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("DOC-009 client print markup escapes content and preserves a reference and its numbered footnote", () => {
  const print = renderPrintDocument({
    title: "Synthetic <script> & company",
    supplier: "Supplier Ltd",
    client: "Client Ltd",
    clauses: [{ id: "definitions", heading: "1. Defined terms", blocks: [{ kind: "paragraph", content: [
      { kind: "text", text: "SLA <conditions>", marks: ["bold"] },
      { kind: "reference", label: "chosen terms", target: "definitions" },
      { kind: "footnote", text: "Formula <input>\nNext explanation." },
    ] }] }],
  })
  assert(print.includes("<title>Synthetic &lt;script&gt; &amp; company</title>"))
  assert(print.includes("<strong>SLA &lt;conditions&gt;</strong>"))
  assert(print.includes('<a href="#clause-definitions">chosen terms</a>'))
  assert(print.includes('id="footnote-marker-1" href="#footnote-1"'))
  assert(print.includes('<li id="footnote-1">Formula &lt;input&gt;\nNext explanation.</li>'))
  assert(!print.includes("<script>") && !print.includes("<input>"))
})

test("DOC-009 the print view uses the selected saved snapshot and excludes internal material in Chromium", () =>
  runBrowserFixture("tests/requirements/DOC-009/print-browser.mjs"))

test("DOC-009 saved client preview preserves editor position and reports stale or failed loads in Chromium", () =>
  runBrowserFixture("tests/requirements/DOC-009/preview-browser.mjs"))
