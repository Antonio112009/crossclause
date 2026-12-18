// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { parseProjectRetention } from "../../../src/lib/project-retention.ts"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("OPS-005 retention accepts an empty period or whole days within the policy range", () => {
  const form = new FormData()
  form.set("archiveDays", "36500")
  form.set("discussionDays", "")
  form.set("checkDays", "1")
  assert.deepEqual(parseProjectRetention(form), { archiveDays: 36500, discussionDays: null, checkDays: 1 })
  for (const invalid of ["0", "36501", "-1", "1.5", "1e2", " 30", "1\n"]) {
    form.set("checkDays", invalid)
    assert.equal(parseProjectRetention(form), null)
  }
  form.delete("checkDays")
  assert.equal(parseProjectRetention(form), null)
})

test("OPS-005 owners set attributed retention periods and review scoped candidates around preservation holds", () =>
  runBrowserFixture("tests/requirements/OPS-005/retention-periods-browser.mjs"))
