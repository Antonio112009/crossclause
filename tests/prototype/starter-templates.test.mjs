// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { findStarterTemplate, starterJurisdiction, starterReviewStatus, starterTemplates } from "../../src/lib/starter-templates.ts"

test("TPL-007 the starter catalogue contains twelve distinct versioned outlines with preparation questions", () => {
  assert.equal(starterTemplates.length, 12)
  assert.equal(new Set(starterTemplates.map(template => template.id)).size, 12)
  assert.equal(new Set(starterTemplates.map(template => template.title)).size, 12)
  assert.equal(starterJurisdiction.code, "EW")
  assert.equal(starterReviewStatus, "Unreviewed structure")
  for (const template of starterTemplates) {
    assert.equal(findStarterTemplate(template.id), template)
    assert(Number.isInteger(template.version) && template.version > 0)
    assert(template.purpose && template.parties && template.assumption)
    assert(template.clauses.length >= 2 && template.inputs.length > 0 && template.questions.length > 0)
    assert.equal(new Set(template.clauses).size, template.clauses.length)
  }
  assert.equal(findStarterTemplate("missing"), undefined)
  assert.equal(findStarterTemplate(["nda"]), undefined)
})
