// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { parseProjectTemplateOutline, pinRequiredOutline, projectTemplateClauseTextLimit, projectTemplateHeadingRows, projectTemplateOutlineText, validateProjectTemplateOutline } from "../../../src/lib/project-template-outlines.ts"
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

test("TPL-001 selected snapshot headings retain their nearest included ancestor", () => {
  const full = "Scope\n  Exceptions\n    Holiday cover\n  Services\nPayment\n  Fees"
  const outline = parseProjectTemplateOutline("Delivery", "", full)
  assert.deepEqual(outline.headingDepths, [0, 1, 2, 1, 0, 1])
  assert.deepEqual(projectTemplateHeadingRows(outline).map(row => row.number), ["1", "1.1", "1.1.1", "1.2", "2", "2.1"])
  assert.equal(projectTemplateOutlineText(outline), full)
  assert.equal(projectTemplateOutlineText(outline, [0, 2, 3, 5]), "Scope\n  Holiday cover\n  Services\nFees")
  assert.equal(projectTemplateOutlineText(outline, [1, 2, 4]), "Exceptions\n  Holiday cover\nPayment")
  assert.equal(parseProjectTemplateOutline("Delivery", "", "    Holiday cover"), null)
  assert.equal(parseProjectTemplateOutline("Delivery", "", "Scope\n    Holiday cover"), null)
  assert.equal(parseProjectTemplateOutline("Delivery", "", "Scope\n   Holiday cover"), null)
  assert.equal(validateProjectTemplateOutline({ ...outline, headingDepths: [0] }), null)
  assert.deepEqual(validateProjectTemplateOutline(outline), outline)
})

test("TPL-001 marks exact numbered headings even when titles repeat", () => {
  const headings = "Definitions\n  Term\n  Term\nPrice"
  const outline = parseProjectTemplateOutline("Supply", "", headings, [], ["4", "3", "3"])
  assert.deepEqual(outline.requiredSections, [3, 4])
  assert.deepEqual(validateProjectTemplateOutline(outline), outline)
  assert.deepEqual(pinRequiredOutline({ ...outline, version: 7 }, ["clause-a", "clause-b", "clause-c", "clause-d"]), {
    name: "Supply", version: 7, sections: [
      { clause: "clause-c", heading: "Term", number: "1.2" },
      { clause: "clause-d", heading: "Price", number: "2" },
    ],
  })
  for (const invalid of ["0", "03", "5", 1.1, null]) {
    assert.equal(parseProjectTemplateOutline("Supply", "", headings, [], [invalid]), null)
  }
  assert.equal(pinRequiredOutline({ ...outline, version: 7, requiredSections: [] }, []), null)
})

test("TPL-001 versioned clause wording validates position, empty entries and text limits", () => {
  const parse = wording => parseProjectTemplateOutline("Services", "", "Scope\nTerms\nTerms", [], [], {}, wording)
  const wording = ["", " Complete by [[Date]].\r\nSend a receipt. ", "Pay [[Price]]."]
  const outline = parse(wording)
  assert.deepEqual(outline.clauseTexts, ["", "Complete by [[Date]].\nSend a receipt.", "Pay [[Price]]."])
  assert.deepEqual(validateProjectTemplateOutline(outline), outline)
  assert.equal(parse(["", "  ", "\n"]).clauseTexts, undefined)
  assert.equal(parse(["Only one position"]), null)
  assert.equal(parse(["", null, ""]), null)
  assert.equal(parse(["", "bad\0text", ""]), null)
  assert.equal(parse(["", "a".repeat(projectTemplateClauseTextLimit + 1), ""]), null)
  const headings = Array(11).fill("Heading").join("\n")
  assert.equal(parseProjectTemplateOutline("Services", "", headings, [], [], {},
    Array(11).fill("a".repeat(projectTemplateClauseTextLimit))), null)
})

test("TPL-001 an editable project outline creates independent drafts with fixed provenance", () =>
  runBrowserFixture("tests/requirements/TPL-001/project-outlines-browser.mjs"))

test("TPL-001 versioned wording seeds distinct clauses and rejects stale, changed and unauthorised publication", () =>
  runBrowserFixture("tests/requirements/TPL-001/template-publication-browser.mjs"))
