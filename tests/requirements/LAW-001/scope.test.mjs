// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { parseReviewDates } from "../../../src/lib/review-dates.ts"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("LAW-001 each review date accepts a calendar day or an explicit blank", () => {
  assert.deepEqual(parseReviewDates("2028-02-29", ""), { execution: "2028-02-29", assessment: null })
  assert.deepEqual(parseReviewDates("", "2027-01-03"), { execution: null, assessment: "2027-01-03" })
  for (const invalid of ["2027-02-29", "2028-04-31", "2027-01-32", "0000-01-01", "2027-1-3", "today", "2027-01-03T00:00:00Z"]) {
    assert.equal(parseReviewDates(invalid, ""), undefined)
    assert.equal(parseReviewDates("", invalid), undefined)
  }
})

test("LAW-001 review scope retains the saved choice and asks for missing dates before legal review", () =>
  runBrowserFixture("tests/requirements/LAW-001/scope-browser.mjs"))
