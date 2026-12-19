// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { readDraft } from "../../../src/lib/contract.ts"
import { checkDraftIntegrity, compareIntegrityFindings, integrityReviewFindings } from "../../../src/lib/draft-integrity.ts"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

const text = value => ({ type: "text", text: value })
const node = (type, ...content) => ({ type, content })
const paragraph = (...content) => node("paragraph", ...content)

test("REV-002 drafting markers group per clause and survive formatting and block structure", () => {
  const draft = structuredClone(readDraft(null))
  draft.clauses.services.content = [
    paragraph(text("Fee [[Pri"), { ...text("ce"), marks: [{ type: "bold" }] }, text("]] or [[price]].")),
    node("table", node("tableRow", node("tableCell", paragraph(text("[[Billing address]]"))))),
    node("bulletList", node("listItem", paragraph(text("[[Start date]]")))),
    paragraph(text("[Price] [[[Ignored]]] [[Broken"), { type: "hardBreak" }, text("Name]] [[No")),
    paragraph(text("Match]] [[Bad"), { type: "reference", attrs: { target: "payment" } }, text("Fit]]")),
  ]
  draft.clauses.termination.content = [paragraph(text("[[Price]]"))]
  const current = checkDraftIntegrity(draft)
  assert.deepEqual(current.findings.map(({ clause, fields }) => ({ clause, fields })), [
    { clause: "services", fields: ["Price", "Billing address", "Start date"] },
    { clause: "termination", fields: ["Price"] },
  ])
  const [first] = integrityReviewFindings(current.findings, [])
  assert.equal(first.severity, "action")
  assert.equal(first.count, 3)
  assert.deepEqual(checkDraftIntegrity(draft, 2).findings, [])

  const amended = structuredClone(draft)
  amended.clauses.termination.content = [paragraph(text("£100"))]
  amended.clauses.services.content[2] = node("bulletList", node("listItem", paragraph(text("[[End date]]"))))
  const comparison = compareIntegrityFindings(draft, amended, null)
  assert.deepEqual(comparison.introduced, [])
  assert.deepEqual(comparison.cleared.map(finding => finding.id), ["termination:unfilled-field"])
  assert.deepEqual(comparison.changed.map(({ before, after }) => [before.fields.at(-1), after.fields.at(-1)]), [
    ["Start date", "End date"],
  ])
})

test("REV-002 shows unfilled fields on saved revisions, gates approval and keeps legacy reports and jobs", () =>
  runBrowserFixture("tests/requirements/REV-002/drafting-fields-browser.mjs"))
