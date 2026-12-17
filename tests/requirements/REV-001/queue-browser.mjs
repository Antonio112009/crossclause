// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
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
  const runs = page.getByRole("region", { name: "Saved check runs", exact: true })
  await runs.getByRole("checkbox", { name: "Missing starter sections", exact: true }).uncheck()
  await button(runs, "Queue selected checks").click()
  await runs.getByText("queued", { exact: true }).waitFor()
  assert.equal(await processIntegrityRun(pool), true)
  await button(runs, "Refresh run status").click()
  await runs.getByText("completed", { exact: true }).waitFor()
  await runs.getByText("1 finding", { exact: true }).click()
  await runs.getByText("Clauses checked · 1", { exact: true }).waitFor()
  assert.equal(await runs.getByText("Starter structure is unavailable for this snapshot.", { exact: true }).count(), 0)

  await runs.getByRole("checkbox", { name: "Empty clauses and unresolved references", exact: true }).uncheck()
  await button(runs, "Queue selected checks").click()
  await button(runs, "Cancel run").click()
  await runs.getByText("cancelled", { exact: true }).waitFor()
  assert.equal(await processIntegrityRun(pool), false)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
