// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { mergeClause } from "../../../src/lib/clause-merge.ts"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

const paragraph = text => ({ type: "paragraph", content: [{ type: "text", text }] })
const list = text => ({ type: "bulletList", content: [{ type: "listItem", content: [paragraph(text)] }] })
const clause = (listText, paragraphText) => ({ type: "doc", content: [list(listText), paragraph(paragraphText)] })

test("DOC-002 independent list and paragraph changes merge while competing edits to a list remain reviewable", () => {
  const base = clause("Send a copy.", "The agreement ends in June.")
  const mine = clause("Send a signed copy.", "The agreement ends in June.")
  const saved = clause("Send a copy.", "The agreement ends in July.")
  assert.deepEqual(mergeClause(base, mine, saved), { draft: clause("Send a signed copy.", "The agreement ends in July.") })
  const competing = clause("Send an unsigned copy.", "The agreement ends in June.")
  assert.deepEqual(mergeClause(base, mine, competing), { variants: { mine, saved: competing } })
})

test("DOC-002 contract lists retain native Word numbering, preview structure and clause links after saving", () =>
  runBrowserFixture("tests/requirements/DOC-002/lists-browser.mjs"))
