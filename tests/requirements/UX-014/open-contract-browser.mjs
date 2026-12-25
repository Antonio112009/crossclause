// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { createContract } from "../../../src/server/contracts.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const dialog = page => page.getByRole("dialog", { name: "Open another contract", exact: true })
const trigger = page => page.getByRole("button", { name: "Open another contract", exact: true })
const strip = page => page.getByRole("navigation", { name: "Open contracts", exact: true })
const titles = (page, group) => dialog(page).getByRole("region", { name: group, exact: true }).getByRole("link").allTextContents()

async function openContract(page, address) {
  await page.goto(address)
  await page.locator(".ProseMirror").waitFor()
}

async function openList(page) {
  await trigger(page).click()
  await dialog(page).getByText("Loading contracts…", { exact: true }).waitFor({ state: "detached" })
}

try {
  const owner = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const reader = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  for (const page of [owner, reader]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const organisation = owner.url()
  const organisationId = new URL(organisation).pathname.split("/")[2]
  const project = async name => {
    const scope = { organisationId, actorId, projectId: randomUUID() }
    assert(await createProject(pool, scope, scope.projectId, name))
    return scope
  }
  const contract = async (scope, title) => {
    const contractId = randomUUID()
    assert(await createContract(pool, { ...scope, contractId }, title))
    return `${organisation}/projects/${scope.projectId}/contracts/${contractId}`
  }
  const [relaunch, mobile] = [await project("Website relaunch"), await project("Mobile app")]
  const relaunchPage = `${organisation}/projects/${relaunch.projectId}`
  const services = await contract(relaunch, "Website services")
  const statement = await contract(relaunch, "Statement of work")
  // Later saves elsewhere fill the recent list, yet this project's contracts still come first.
  for (let release = 1; release <= 9; release++) await contract(mobile, `App release ${release}`)

  await openContract(owner, services)
  assert.equal(await strip(owner).count(), 0)
  await openList(owner)
  assert.deepEqual(await titles(owner, "Website relaunch"), ["Statement of work"])
  assert.equal((await titles(owner, "Other projects"))[0], "App release 9 Mobile app")
  assert.deepEqual(await titles(owner, "Project"), ["All contracts in this project", "New contract"])
  await owner.keyboard.press("Escape")
  await dialog(owner).waitFor({ state: "hidden" })
  assert(await trigger(owner).evaluate(control => control === document.activeElement))

  // Typing narrows the list by project too, and Enter opens the first result in a tab of its own.
  await openList(owner)
  await owner.keyboard.type("mobile release 3")
  await dialog(owner).getByRole("link", { name: "App release 3 Mobile app", exact: true }).waitFor()
  await dialog(owner).getByRole("link", { name: "App release 9 Mobile app", exact: true }).waitFor({ state: "detached" })
  await owner.keyboard.press("ControlOrMeta+a")
  await owner.keyboard.type("statement")
  await dialog(owner).getByRole("link", { name: "Statement of work", exact: true }).waitFor()
  await owner.keyboard.press("Enter")
  await owner.waitForURL(statement)
  await strip(owner).getByRole("link", { name: "Website services", exact: true }).waitFor()
  assert.equal(await trigger(owner).count(), 1)
  assert.equal(await strip(owner).getByRole("button", { name: "Open another contract", exact: true }).count(), 1)

  // A failed list says so and still leads to the project.
  await owner.route("**/quick-search?**", route => route.abort())
  await openList(owner)
  await dialog(owner).getByText("The contract list is unavailable. You can still open the project.", { exact: true }).waitFor()
  await dialog(owner).getByRole("link", { name: "All contracts in this project", exact: true }).click()
  await owner.waitForURL(relaunchPage)
  await owner.unroute("**/quick-search?**")

  // The names in the top bar lead to their pages, and the product name leads Home.
  const bar = owner.getByRole("banner")
  await bar.getByRole("link", { name: "Browser Fixture Studio", exact: true }).click()
  await owner.waitForURL(organisation)
  await owner.goBack()
  await bar.getByRole("link", { name: "Website relaunch", exact: true }).waitFor()

  // The map button shows the map and brings the text back.
  await openContract(owner, services)
  const map = owner.getByRole("button", { name: "Link map", exact: true })
  assert.equal(await map.getAttribute("aria-pressed"), "false")
  await map.click()
  await owner.getByRole("heading", { name: "Link map", exact: true }).waitFor()
  assert.equal(await map.getAttribute("aria-pressed"), "true")
  await map.click()
  await owner.getByRole("heading", { name: "Link map", exact: true }).waitFor({ state: "detached" })
  await owner.locator(".ProseMirror[contenteditable=true]").waitFor()

  // Unsaved wording keeps the current contract open, as it does for the tabs.
  await owner.route("**/*", route => route.request().method() === "POST" ? route.abort() : route.continue())
  await owner.locator(".clause-body p").first().click()
  await owner.keyboard.type("Unsaved wording")
  await openList(owner)
  await dialog(owner).getByRole("link", { name: "Statement of work", exact: true }).click()
  await dialog(owner).getByText("Save your changes before switching tabs.", { exact: true }).waitFor()
  assert.equal(owner.url(), services)
  await owner.keyboard.press("Escape")
  await owner.unroute("**/*")
  await owner.locator(".clause-body p").first().click()
  await owner.keyboard.type(".")
  await owner.locator(".contract-status").getByText(/^Saved/).first().waitFor()

  // A phone keeps the list on one line with the tabs and the map in View.
  await owner.setViewportSize({ width: 390, height: 844 })
  assert.equal(await map.isVisible(), false)
  assert((await strip(owner).boundingBox()).height < 50)
  assert.equal(await owner.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0)
  await owner.getByRole("button", { name: "View · Write", exact: true }).click()
  await owner.getByRole("menuitemradio", { name: "Link map", exact: true }).click()
  await owner.getByRole("heading", { name: "Link map", exact: true }).waitFor()
  await owner.getByRole("button", { name: "Back to the text", exact: true }).click()
  await openList(owner)
  await owner.keyboard.press("Escape")
  await owner.setViewportSize({ width: 1440, height: 900 })
  await owner.getByRole("link", { name: "Crossclause home", exact: true }).click()
  await owner.waitForURL(origin + "/workspace")
  await owner.getByRole("link", { name: "Crossclause home", exact: true }).waitFor()

  // A reader of one project sees no other project and cannot start a contract.
  await owner.goto(relaunchPage + "/people")
  const viewer = { email: "reader@example.test", name: "Synthetic Reader", role: "reader", password }
  await registerColleague(owner, reader, viewer)
  await enrolFirstSession(reader, { origin, ...viewer })
  await openContract(reader, services)
  await openList(reader)
  assert.deepEqual(await titles(reader, "Website relaunch"), ["Statement of work"])
  assert.equal(await dialog(reader).getByRole("region", { name: "Other projects", exact: true }).count(), 0)
  assert.deepEqual(await titles(reader, "Project"), ["All contracts in this project"])
} finally {
  await Promise.all([browser.close(), pool.end()])
}
