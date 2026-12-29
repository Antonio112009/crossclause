// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { createContract } from "../../../src/server/contracts.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { chooseLanguage } from "../../browser/account-menu.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, hasTouch: true })
  page.setDefaultTimeout(7500)
  await enrolFirstSession(page, { origin, email: "owner@example.test", password })
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const scope = {
    actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID, organisationId: new URL(page.url()).pathname.split("/")[2],
    projectId: randomUUID(), contractId: randomUUID(),
  }
  assert(await createProject(pool, scope, scope.projectId, "Chat settings project"))
  assert(await createContract(pool, scope, "Chat settings agreement", { id: "sow", version: 1 }))
  const contract = page.url() + "/projects/" + scope.projectId + "/contracts/" + scope.contractId
  const requests = []
  page.on("request", request => {
    if (request.url() === contract + "/chat") requests.push(request.method())
  })
  await page.goto(contract)
  const editor = page.locator(".tiptap[contenteditable=true]")
  await editor.waitFor()
  const selection = () => editor.evaluate(element => element.editor.state.selection.toJSON())
  await page.getByRole("button", { name: /Scope and deliverables$/ }).first().click()
  const paragraph = editor.locator(".clause-body p").nth(1)
  await paragraph.click()
  await page.keyboard.type("Scope of work")
  await page.keyboard.press("Shift+ArrowLeft")
  await page.keyboard.press("Shift+ArrowLeft")
  // The editor receives the browser's selectionchange after the key event.
  await page.waitForFunction(element => {
    const { doc, selection } = element.editor.state
    return doc.textBetween(selection.from, selection.to) === "rk"
  }, await editor.elementHandle())
  const before = await selection()
  const trigger = page.getByRole("button", { name: "Chat settings", exact: true })
  assert.equal(await page.getByRole("tab", { name: "Chat", exact: true }).count(), 0)
  await trigger.press("Enter")
  const explanation = page.getByRole("dialog", { name: "Local chat is off" })
  await explanation.getByText(/Ask your administrator/).waitFor()
  await page.keyboard.press("Escape")
  await explanation.waitFor({ state: "hidden" })
  assert.deepEqual(await selection(), before)
  assert(await trigger.evaluate(element => document.activeElement === element))

  await page.goto(contract + "?revision=1")
  await page.getByTestId("canvas").waitFor()
  assert.equal(await trigger.count(), 0)
  await page.goto(origin + "/workspace")
  await chooseLanguage(page, "ru")
  await page.getByRole("heading", { name: "Организации", exact: true, level: 1 }).waitFor()
  await page.setViewportSize({ width: 834, height: 1112 })
  await page.goto(contract)
  await editor.waitFor()
  await page.getByRole("button", { name: "Настройки чата", exact: true }).tap()
  const help = page.getByRole("dialog", { name: "Локальный чат выключен" })
  await help.getByText(/Попросите администратора/).waitFor()
  const bounds = await help.boundingBox()
  assert(bounds.x >= 0 && bounds.x + bounds.width <= 834)
  assert.deepEqual(requests, [])
  const denied = await page.request.post(contract + "/chat", { data: { action: "open" }, headers: { origin } })
  assert.equal(denied.status(), 404)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
