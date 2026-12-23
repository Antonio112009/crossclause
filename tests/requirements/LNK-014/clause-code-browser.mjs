// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { createContract, readContract } from "../../../src/server/contracts.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const button = (parent, name) => parent.getByRole("button", { name, exact: true })

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(7500)
  await enrolFirstSession(page, { origin, email: "owner@example.test", password })
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const scope = { organisationId: new URL(page.url()).pathname.split("/")[2], actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID,
    projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Clause ID fixture"))
  assert(await createContract(pool, scope, "Synthetic identified agreement", { id: "sow", version: 1 }))
  const { draft: { order } } = await readContract(pool, scope)
  const expected = "C-" + order[3].slice("clause-".length, "clause-".length + 6).toUpperCase()
  await page.goto(`${page.url()}/projects/${scope.projectId}/contracts/${scope.contractId}`)
  const outline = page.locator(".outline-item")
  await outline.nth(3).click()
  const heading = (await outline.nth(3).locator("span").nth(1).textContent()).trim()
  const inspector = page.getByRole("complementary", { name: "Reference inspector", exact: true })
  const code = inspector.locator(".clause-code")
  assert.equal(await code.textContent(), expected)

  await button(page, "Move selected clause up").click()
  await page.locator(".outline-item[aria-current=location]").getByText("03", { exact: true }).waitFor()
  assert.equal(await code.textContent(), expected)
  await page.getByRole("status").filter({ hasText: /^Saved/ }).waitFor()
  assert.equal((await readContract(pool, scope)).draft.order[2], order[3])

  await outline.first().click()
  assert.notEqual(await code.textContent(), expected)
  await page.keyboard.press("Control+k")
  const palette = page.getByRole("dialog", { name: "Commands", exact: true })
  await palette.getByRole("searchbox").fill(expected.toLowerCase())
  assert.equal(await palette.locator("[data-command-result]").count(), 1)
  await palette.getByText(expected, { exact: true }).waitFor()
  await page.keyboard.press("Enter")
  await page.locator(".outline-item[aria-current=location]").getByText(heading, { exact: true }).waitFor()

  assert(!(await page.getByTestId("canvas").textContent()).includes(expected))
  const response = await page.request.get(`${page.url().split("?")[0]}/preview?revision=2`)
  assert.equal(response.status(), 200)
  const copy = await response.text()
  assert(copy.includes(heading))
  assert(!copy.includes(expected))
} finally {
  await Promise.all([browser.close(), pool.end()])
}
