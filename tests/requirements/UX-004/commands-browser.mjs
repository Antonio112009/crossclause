// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { createContract } from "../../../src/server/contracts.ts"
import { setProjectArchived } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const browser = await chromium.launch()
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const palette = page => page.getByRole("dialog", { name: "Commands" })
const search = page => palette(page).getByRole("searchbox", { name: "Search commands, clauses and tabs" })
const trigger = page => page.getByRole("button", { name: "Open commands", exact: true })

try {
  const owner = await browser.newPage()
  const reader = await browser.newPage({ viewport: { width: 768, height: 900 }, hasTouch: true })
  for (const page of [owner, reader]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.getByLabel("Project name").fill("Command palette fixture")
  await owner.getByRole("button", { name: "Create project", exact: true }).click()
  await owner.getByRole("heading", { name: "Command palette fixture", exact: true }).waitFor()
  const project = owner.url()
  const [, , organisationId, , projectId] = new URL(project).pathname.split("/")
  const contractId = randomUUID()
  const scope = { organisationId, projectId, contractId, actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID }
  assert(await createContract(pool, scope, "Synthetic palette draft", { id: "sow", version: 1 }))
  const contract = project + "/contracts/" + contractId

  await owner.goto(project + "/people")
  const colleague = { email: "reader@example.test", name: "Palette Reader", role: "reader", password }
  await registerColleague(owner, reader, colleague)
  await enrolFirstSession(reader, { origin, ...colleague })
  await owner.goto(contract)
  const canvas = owner.getByTestId("canvas")
  const editor = canvas.locator(".tiptap[contenteditable=true]")
  await editor.waitFor()
  await editor.locator("[data-clause] p").first().click()
  await owner.keyboard.press("k")
  assert.match(await editor.textContent(), /k/)
  assert.equal(await palette(owner).count(), 0)
  await owner.keyboard.press("Control+k")
  await search(owner).fill("6 fees")
  const fees = palette(owner).getByRole("button", { name: /Fees and payment/ })
  await fees.waitFor()
  await owner.keyboard.press("ArrowDown")
  assert(await fees.evaluate(element => document.activeElement === element))
  await owner.keyboard.press("Enter")
  await palette(owner).waitFor({ state: "hidden" })
  await owner.locator(".outline-item[aria-current=location]").getByText("Fees and payment", { exact: true }).waitFor()

  await trigger(owner).focus()
  await owner.keyboard.press("Meta+k")
  await search(owner).fill("search this project")
  await owner.keyboard.press("Escape")
  await palette(owner).waitFor({ state: "hidden" })
  assert(await trigger(owner).evaluate(element => document.activeElement === element))

  await owner.evaluate(() => { window.print = () => { throw Error("The editor must open the saved preview first.") } })
  await owner.keyboard.press("Control+k")
  await search(owner).fill("Print preview")
  await owner.keyboard.press("Enter")
  const preview = owner.getByRole("dialog", { name: "Client preview", exact: true })
  await preview.getByText(/^Saved revision /).waitFor()
  const document = preview.frameLocator('iframe[title="Saved client document"]')
  await document.getByRole("heading", { name: "Synthetic palette draft", exact: true }).waitFor()
  await preview.getByRole("button", { name: "Close client preview", exact: true }).click()
  await preview.waitFor({ state: "hidden" })

  const payment = editor.locator("section[data-clause]").filter({ hasText: "Fees and payment" })
  await payment.locator("p").first().click()
  await owner.keyboard.insertText("л")
  await payment.getByText("л", { exact: true }).waitFor()
  assert.equal(await palette(owner).count(), 0)
  await editor.dispatchEvent("keydown", { key: "л", code: "KeyK", ctrlKey: true, isComposing: true })
  assert.equal(await palette(owner).count(), 0)
  await editor.dispatchEvent("keydown", { key: "л", code: "KeyK", ctrlKey: true })
  await search(owner).fill("Scope and deliverables")
  await owner.keyboard.press("Enter")
  await owner.locator(".outline-item[aria-current=location]").getByText("Scope and deliverables", { exact: true }).waitFor()
  await trigger(owner).focus()
  await trigger(owner).dispatchEvent("keydown", { key: "л", metaKey: true })
  await search(owner).waitFor()
  await owner.keyboard.press("Escape")
  assert(await trigger(owner).evaluate(element => document.activeElement === element))
  await owner.keyboard.press("Control+k")
  await search(owner).fill("Undo edit")
  await owner.keyboard.press("Enter")
  await payment.getByText("л", { exact: true }).waitFor({ state: "hidden" })
  await owner.keyboard.press("Control+k")
  await search(owner).fill("Redo edit")
  await owner.keyboard.press("Enter")
  await payment.getByText("л", { exact: true }).waitFor()

  const alternateId = randomUUID()
  assert(await createContract(pool, { ...scope, contractId: alternateId }, "Synthetic alternate palette draft"))
  const alternate = project + "/contracts/" + alternateId + "?revision=1"
  await owner.getByRole("status").filter({ hasText: /^Saved/ }).waitFor()
  await owner.goto(alternate)
  await owner.getByRole("status").getByText("Revision 1 · Read only", { exact: true }).waitFor()
  await owner.goto(contract)
  const tabs = owner.getByRole("navigation", { name: "Open contracts", exact: true })
  await tabs.getByRole("link", { name: "Synthetic alternate palette draft, revision 1", exact: true }).waitFor()
  await owner.route(contract, route => route.request().method() === "POST" ? route.abort() : route.continue())
  await editor.locator("[data-clause] p").first().click()
  await owner.keyboard.insertText("Synthetic unsaved command test.")
  const retry = owner.getByRole("button", { name: "Retry", exact: true })
  await retry.waitFor()

  async function switchFromPalette() {
    await owner.keyboard.press("Control+k")
    await search(owner).fill("tab alternate")
    await palette(owner).getByRole("region", { name: "Open tabs", exact: true })
      .getByRole("button", { name: "Synthetic alternate palette draft, revision 1 · Command palette fixture", exact: true }).waitFor()
    await owner.keyboard.press("Enter")
  }
  await switchFromPalette()
  await tabs.getByRole("status").getByText("Save your changes before switching tabs.", { exact: true }).waitFor()
  assert.equal(owner.url(), contract)
  await owner.unroute(contract)
  await owner.getByRole("status").filter({ hasText: /^Saved/ }).waitFor()
  await switchFromPalette()
  await owner.waitForURL(alternate)
  await owner.getByRole("status").getByText("Revision 1 · Read only", { exact: true }).waitFor()

  await owner.goto(contract)
  await canvas.getByText("Synthetic unsaved command test.").waitFor()
  await trigger(owner).click()
  await search(owner).fill("Name a snapshot")
  await owner.keyboard.press("Enter")
  await owner.waitForURL(contract + "/versions#item-name")
  await owner.getByLabel(/^Snapshot name for revision /).fill("Synthetic palette snapshot")
  await owner.getByRole("button", { name: "Save snapshot", exact: true }).click()
  await owner.getByRole("link", { name: "Open snapshot Synthetic palette snapshot", exact: true }).waitFor()

  await reader.goto(contract)
  await trigger(reader).tap()
  await search(reader).waitFor()
  for (const name of ["Name a snapshot", "Undo edit", "Redo edit", "Print preview", "Open internal notes"]) {
    assert.equal(await palette(reader).getByRole("button", { name, exact: true }).count(), 0)
  }
  await search(reader).fill("search this project")
  await palette(reader).getByRole("button", { name: "Search this project", exact: true }).tap()
  await reader.waitForURL(`${origin}/workspace/${organisationId}/search?project=${projectId}`)
  assert.equal(await reader.getByLabel("Project", { exact: true }).inputValue(), projectId)
  await reader.getByLabel("Words or quoted phrase").fill("synthetic palette draft")
  await reader.getByRole("button", { name: "Search", exact: true }).click()
  await reader.getByRole("region", { name: "Contracts" }).getByRole("link", { name: /Synthetic palette draft/ }).waitFor()
  assert.equal(await setProjectArchived(pool, scope, 1, true), "saved")
  assert.equal((await reader.request.get(reader.url())).status(), 404)
  await reader.goto(contract)
  await trigger(reader).tap()
  await search(reader).waitFor()
  assert.equal(await palette(reader).getByRole("button", { name: "Search this project", exact: true }).count(), 0)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
