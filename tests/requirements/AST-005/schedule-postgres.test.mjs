// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import assert from "node:assert/strict"
import { nextScheduleTime } from "../../../src/server/schedule-rules.ts"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("AST-005 UTC schedules skip missed intervals and advance strictly past the boundary", () => {
  const next = (time, frequency = "daily", weekday = 1) =>
    nextScheduleTime({ frequency, time: "09:30", weekday }, new Date(time))?.toISOString()
  assert.equal(next("2027-02-28T09:29:59.999Z"), "2027-02-28T09:30:00.000Z")
  assert.equal(next("2027-02-28T09:30:00.000Z"), "2027-03-01T09:30:00.000Z")
  assert.equal(next("2027-02-28T19:00:00Z", "weekly"), "2027-03-01T09:30:00.000Z")
  assert.equal(next("2027-02-28T09:30:00Z", "weekly", 7), "2027-03-07T09:30:00.000Z")
  assert.equal(next("2027-03-01T09:29:00Z", "weekly", 7), "2027-03-07T09:30:00.000Z")
  assert.equal(next("2027-01-01T00:00:00Z", "none"), undefined)
})

test("AST-005 edit bursts coalesce, only the author can decide once and revoked rules stop", () =>
  runBrowserFixture("tests/requirements/AST-005/schedule-postgres.mjs", {
    ...process.env, CROSSCLAUSE_LOCAL_CHAT: "0", CROSSCLAUSE_CHAT_MODELS: "[]",
  }))
