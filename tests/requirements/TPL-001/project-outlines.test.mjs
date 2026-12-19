// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { parseProjectTemplateOutline } from "../../../src/lib/project-template-outlines.ts"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("TPL-001 reusable outlines validate headings and normalise required brief fields", () => {
  assert.deepEqual(parseProjectTemplateOutline(" Delivery ", " Optional ", " Scope\r\n \r\n Payment "), {
    name: "Delivery", purpose: "Optional", headings: ["Scope", "Payment"], requiredFields: [],
  })
  assert.deepEqual(parseProjectTemplateOutline("Delivery", "", "Payment", ["paymentCurrency", "otherParty", "otherParty"]).requiredFields,
    ["otherParty", "paymentCurrency"])
  assert.equal(parseProjectTemplateOutline("Delivery", "", "Payment", ["privateField"]), null)
  assert.equal(parseProjectTemplateOutline("Delivery", "", "\r\n"), null)
  assert.equal(parseProjectTemplateOutline("Delivery", "", "a".repeat(97)), null)
  assert.equal(parseProjectTemplateOutline("Delivery", "", Array(41).fill("Heading").join("\n")), null)
  assert.equal(parseProjectTemplateOutline("Delivery", "", Array(40).fill("a".repeat(96)).join("\r\n")).headings.length, 40)
})

test("TPL-001 an editable project outline creates independent drafts with fixed provenance", () =>
  runBrowserFixture("tests/requirements/TPL-001/project-outlines-browser.mjs"))

test("TPL-001 publication versions preserve earlier drafts and reject competing, withdrawn and unauthorised changes", () =>
  runBrowserFixture("tests/requirements/TPL-001/template-publication-browser.mjs"))
