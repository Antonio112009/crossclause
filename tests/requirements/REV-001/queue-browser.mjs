// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { processIntegrityRun } from "../../../src/server/integrity-runs.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const browser = await chromium.launch()
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const button = (page, name) => page.getByRole("button", { name, exact: true })
try {
  const page = await browser.newPage()
  page.setDefaultTimeout(7500)
  await enrolFirstSession(page, { origin, email: "owner@example.test", password })
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.getByLabel("Project name").fill("Queued check fixture")
  await button(page, "Create project").click()
  await page.getByRole("heading", { name: "Queued check fixture", exact: true }).waitFor()
  await page.getByLabel("Contract title").fill("Queued check agreement")
  await button(page, "Create blank draft").click()
  await page.waitForURL(/\/contracts\/[a-f0-9-]+$/)

  await page.goto(page.url() + "/versions")
  await page.getByLabel("Snapshot name for revision 1", { exact: true }).fill("Fixed checks")
  await button(page, "Save snapshot").click()
  await page.getByRole("link", { name: "Check integrity of snapshot Fixed checks", exact: true }).click()
  await page.waitForURL(/\/checks\?snapshot=/)
  const filtered = new URL(page.url())
  filtered.searchParams.set("type", "empty-clause")
  await page.goto(filtered.href)
  const runs = page.getByRole("region", { name: "Saved check runs", exact: true })
  const starterSelection = runs.getByRole("checkbox", { name: "Missing starter sections", exact: true })
  await starterSelection.uncheck()
  await button(runs, "Queue selected checks").click()
  await runs.getByText("queued", { exact: true }).waitFor()
  const first = runs.locator("li[id^='check-run-']").first()
  await first.getByText(/Revision 1 · Rules version \d+ · Executor version 4 · Parameter version 1/).waitFor()
  await first.getByText("Waiting for worker", { exact: true }).waitFor()
  await first.getByText("Not selected", { exact: true }).waitFor()
  const runId = (await first.getAttribute("id")).slice("check-run-".length)
  const progress = new URL(page.url())
  progress.pathname += "/progress"
  progress.searchParams.set("run", `${runId}:queued`)
  const initialProgress = await page.request.get(progress.href)
  assert.deepEqual(await initialProgress.json(), { changed: false })
  assert.match(initialProgress.headers()["cache-control"], /private, no-store/)
  const signedOut = await browser.newContext()
  try {
    assert.equal((await signedOut.request.get(progress.href)).status(), 401)
  } finally {
    await signedOut.close()
  }
  const otherSnapshot = new URL(progress)
  otherSnapshot.searchParams.set("snapshot", randomUUID())
  assert.equal((await page.request.get(otherSnapshot.href)).status(), 404)

  await starterSelection.uncheck()
  const progressRequest = url => url.pathname.endsWith("/checks/progress")
  await page.route(progressRequest, route => route.fulfill({ status: 503, json: { error: "identity_unavailable" } }))
  await runs.getByText("Live updates are delayed. You can refresh the run status below.", { exact: true }).waitFor()
  assert.equal(await first.getByText("queued", { exact: true }).count(), 1)
  assert(await button(runs, "Refresh run status").isEnabled())
  await page.unroute(progressRequest)
  await page.evaluate(() => window.scrollTo(0, 100))
  await page.waitForFunction(() => window.scrollY === 100)
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" })
    document.dispatchEvent(new Event("visibilitychange"))
  })
  assert.equal(await processIntegrityRun(pool), true)
  assert.deepEqual(await (await page.request.get(progress.href)).json(), { changed: true })
  assert.equal(await first.getByText("queued", { exact: true }).count(), 1)
  await page.evaluate(() => {
    Reflect.deleteProperty(document, "visibilityState")
    document.dispatchEvent(new Event("visibilitychange"))
  })
  await runs.getByText("completed", { exact: true }).waitFor()
  assert.equal(await starterSelection.isChecked(), false)
  assert.equal(await page.getByLabel("Finding type", { exact: true }).inputValue(), "empty-clause")
  assert.equal(await page.evaluate(() => window.scrollY), 100)
  assert.equal(await runs.getByText("Run status updates while this report is open.", { exact: true }).count(), 0)
  await starterSelection.check()
  await runs.getByText("1 finding", { exact: true }).click()
  await runs.getByText("Clauses checked · 1", { exact: true }).waitFor()
  await first.locator("dd").getByText("Completed", { exact: true }).waitFor()
  await first.getByText("Not selected", { exact: true }).waitFor()

  await runs.getByRole("checkbox", { name: "Empty clauses, unresolved references, unfilled fields and repeated numbers", exact: true }).uncheck()
  await button(runs, "Queue selected checks").click()
  await button(runs, "Cancel run").click()
  await runs.getByText("cancelled", { exact: true }).waitFor()
  await runs.locator("dd").getByText("Cancelled", { exact: true }).waitFor()
  assert.equal(await processIntegrityRun(pool), false)
  await button(runs, "Queue selected checks").click()
  await runs.getByText("queued", { exact: true }).waitFor()
  const lease = randomUUID()
  assert.equal((await pool.query("SELECT run_id FROM crossclause.claim_integrity_run($1, 4)", [lease])).rowCount, 1)
  await first.getByText("Run in progress", { exact: true }).first().waitFor()
  assert.equal((await pool.query("SELECT crossclause.finish_integrity_run($1, 'failed', NULL) AS result", [lease])).rows[0].result, true)
  await button(runs, "Retry failed run").click()
  const retry = runs.getByRole("listitem").filter({ hasText: "Retry of failed run" })
  await retry.getByText("queued", { exact: true }).waitFor()
  assert.equal(await processIntegrityRun(pool), true)
  await button(runs, "Refresh run status").click()
  await retry.getByText("completed", { exact: true }).waitFor()
  await retry.locator("dd").getByText("Completed", { exact: true }).waitFor()
  await retry.getByText("Not applicable · No bundled starter", { exact: true }).waitFor()
  await runs.getByText("failed", { exact: true }).waitFor()
  assert.equal(await button(runs, "Retry failed run").count(), 0)

  await runs.getByRole("checkbox", { name: "Empty clauses, unresolved references, unfilled fields and repeated numbers", exact: true }).uncheck()
  await button(runs, "Queue selected checks").click()
  await first.getByText("queued", { exact: true }).waitFor()
  const olderLease = randomUUID()
  assert.equal((await pool.query("SELECT run_id FROM crossclause.claim_integrity_run($1, 4)", [olderLease])).rowCount, 1)
  const olderResult = { checkedClauses: null, starter: "unavailable", findings: [] }
  assert.equal((await pool.query("SELECT crossclause.finish_integrity_run($1, 'completed', $2::jsonb) AS result",
    [olderLease, JSON.stringify(olderResult)])).rows[0].result, true)
  await button(runs, "Refresh run status").click()
  await first.getByText("Starter result unavailable", { exact: true }).waitFor()
  await first.getByText("Not selected", { exact: true }).waitFor()
} finally {
  await Promise.all([browser.close(), pool.end()])
}
