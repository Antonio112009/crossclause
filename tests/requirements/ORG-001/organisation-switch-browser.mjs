// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { createOrganisation } from "../../../src/server/organisations.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(7500)
  const button = (parent, name) => parent.getByRole("button", { name, exact: true })
  await enrolFirstSession(page, { origin, email: "owner@example.test", password })
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.getByLabel("Project name", { exact: true }).fill("Synthetic switcher project")
  await button(page, "Create project").click()
  await page.getByRole("heading", { name: "Synthetic switcher project", exact: true }).waitFor()
  await page.getByLabel("Contract title", { exact: true }).fill("Synthetic contract before switching")
  await button(page, "Create blank draft").click()
  await page.waitForURL(/\/contracts\/[a-f0-9-]+$/)
  const contract = page.url()
  const canvas = page.getByTestId("canvas")
  const cachedText = "Synthetic wording to retain during the switch."
  const secondName = "Synthetic destination company"
  const second = await createOrganisation(pool, {
    actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID, organisationId: randomUUID(),
  }, secondName)
  assert(second)

  const matchesSave = request => request.method() === "POST" && (request.postData()?.includes(cachedText) ?? false)
  await page.route(contract, route => matchesSave(route.request()) ? route.abort() : route.continue())
  await canvas.locator(".tiptap p").first().click()
  await page.keyboard.insertText(cachedText)
  await canvas.getByText(cachedText, { exact: true }).waitFor()
  await button(page, "Retry").waitFor()

  const dialog = page.getByRole("dialog", { name: "Switch organisation", exact: true })
  async function choose() {
    await button(page, "Switch organisation").click()
    await button(dialog, secondName).click()
    await dialog.getByText(/Save your changes before opening/).waitFor()
  }
  await choose()
  await button(dialog, "Return to draft").click()
  await dialog.waitFor({ state: "hidden" })
  await canvas.getByText(cachedText, { exact: true }).waitFor()
  await choose()
  const unsuccessful = page.waitForEvent("requestfailed", { predicate: matchesSave })
  await button(dialog, "Save and switch").click()
  await unsuccessful
  await dialog.getByText("Could not save your edits. Try again before switching.", { exact: true }).waitFor()
  assert.equal(page.url(), contract)
  await canvas.getByText(cachedText, { exact: true }).waitFor()

  await page.unroute(contract)
  await button(dialog, "Save and switch").click()
  await page.waitForURL(origin + "/workspace/" + second.id)
  await page.getByRole("heading", { name: secondName, exact: true }).waitFor()
  assert.equal(await page.getByText(cachedText, { exact: true }).count(), 0)
  assert.equal(await page.getByRole("navigation", { name: "Open contracts", exact: true }).count(), 0)
  await page.goto(contract)
  await canvas.getByText(cachedText, { exact: true }).waitFor()
  await button(page, "Switch organisation").click()
  await button(dialog, secondName).click()
  await page.waitForURL(origin + "/workspace/" + second.id)
  await page.getByRole("heading", { name: secondName, exact: true }).waitFor()
} finally {
  await Promise.all([browser.close(), pool.end()])
}
