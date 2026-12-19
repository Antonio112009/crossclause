// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { parseLetterhead, plainLetterhead } from "../../../src/lib/letterheads.ts"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("TPL-008 list indentation and footnote size accept only published choices", () => {
  const values = { ...plainLetterhead, name: "Synthetic typography layout" }
  assert.deepEqual(parseLetterhead({ ...values, listIndent: "18", footnoteFontSize: "" }), values)
  assert.deepEqual(parseLetterhead({ ...values, listIndent: "24", footnoteFontSize: "11.5" }),
    { ...values, listIndent: 24, footnoteFontSize: 11.5 })
  for (const change of [{ listIndent: 19 }, { listIndent: "-24" }, { footnoteFontSize: 11.2 },
    { footnoteFontSize: 13 }, { footnoteFontSize: Infinity }, { footnoteFontSize: "inherit" }]) {
    assert.equal(parseLetterhead({ ...values, ...change }), null)
  }
})

test("TPL-008 list and footnote typography persists in previews, native Word and pinned revisions", () =>
  runBrowserFixture("tests/requirements/TPL-008/list-and-footnote-styles-browser.mjs"))
