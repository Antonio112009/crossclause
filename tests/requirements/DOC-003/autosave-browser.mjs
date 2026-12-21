// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { Pool } from "pg"
import { chromium } from "playwright"
import { listContractRevisions, readContract } from "../../../src/server/contracts.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const browser = await chromium.launch()
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(7500)
  const button = name => page.getByRole("button", { name, exact: true })
  const warning = () => page.evaluate(() => {
    const event = new Event("beforeunload", { cancelable: true })
    window.dispatchEvent(event)
    return event.defaultPrevented
  })
  await enrolFirstSession(page, { origin, email: "owner@example.test", password })
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.getByLabel("Project name").fill("Lost acknowledgement project")
  await button("Create project").click()
  await page.getByRole("heading", { name: "Lost acknowledgement project", exact: true }).waitFor()
  await page.getByLabel("Contract title", { exact: true }).fill("Synthetic autosave agreement")
  await button("Create blank draft").click()
  await page.waitForURL(/\/contracts\/[a-f0-9-]+$/)
  const contract = page.url()
  const [, , organisationId, , projectId, , contractId] = new URL(contract).pathname.split("/")
  const scope = { organisationId, projectId, contractId, actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID }
  let lostAcknowledgement = false
  let writeRequests = 0
  const checked = Promise.withResolvers()
  await page.route(contract, async route => {
    const request = route.request()
    if (request.method() !== "POST" || !request.headers()["next-action"]) return route.continue()
    writeRequests += 1
    if (lostAcknowledgement) {
      await checked.promise
      return route.continue()
    }
    const response = await route.fetch()
    assert(response.ok())
    lostAcknowledgement = true
    await route.abort("connectionreset")
  })

  const body = page.getByTestId("canvas").locator(".clause-body")
  const text = "This sentence survives a lost save acknowledgement."
  await body.locator("p").click()
  await page.keyboard.insertText(text)
  await page.getByRole("status").filter({ hasText: /^Could not save$/ }).waitFor()
  assert(lostAcknowledgement)
  await body.getByText(text, { exact: true }).waitFor()
  assert.equal(await warning(), true)
  const before = await readContract(pool, scope)
  assert.equal(before.revision, 2)
  assert.equal(before.draft.clauses[before.draft.order[0]].content[0].content[0].text, text)

  await button("Retry").click()
  checked.resolve()
  await page.getByRole("status").filter({ hasText: /^Saved/ }).waitFor()
  assert.equal(writeRequests, 2)
  assert.equal(await warning(), false)
  assert.equal(await page.locator("time.saved-at").getAttribute("datetime"), before.savedAt.toISOString())
  assert.deepEqual(await readContract(pool, scope), before)
  assert.deepEqual((await listContractRevisions(pool, scope)).revisions.map(item => item.revision), [2, 1])
  await page.reload()
  await body.getByText(text, { exact: true }).waitFor()
} finally {
  await Promise.all([browser.close(), pool.end()])
}
