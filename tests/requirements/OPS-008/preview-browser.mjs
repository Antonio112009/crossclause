// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { createContract } from "../../../src/server/contracts.ts"
import { createProject } from "../../../src/server/projects.ts"
import { chooseLanguage } from "../../browser/account-menu.mjs"
import { enrolFirstSession } from "../../browser/first-session.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()

try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 960 }, hasTouch: true })
  await enrolFirstSession(page, { origin, email: "owner@example.test", password })
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const scope = {
    organisationId: new URL(page.url()).pathname.split("/")[2], actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID,
    projectId: randomUUID(), contractId: randomUUID(),
  }
  assert(await createProject(pool, scope, scope.projectId, "Local processing"))
  assert(await createContract(pool, scope, "Local agreement", { id: "sow", version: 1 }))
  const contract = page.url() + "/projects/" + scope.projectId + "/contracts/" + scope.contractId
  const redirect = origin + "/unexpected-chat-redirect"
  const unexpected = []
  const sends = []
  page.on("request", request => {
    if (request.url() === redirect || new URL(request.url()).origin !== origin) unexpected.push(request.url())
  })
  await page.route(contract + "/chat", async route => {
    const request = route.request()
    if (request.postDataJSON().action !== "send") return route.continue()
    sends.push(request.postDataBuffer())
    if (sends.length !== 2) return route.continue()
    // The server recorded the turn, but a redirect replaced its reply.
    const response = await route.fetch({ maxRedirects: 0 })
    assert.equal(response.status(), 200)
    await route.fulfill({ status: 307, headers: { location: redirect } })
  })

  await page.goto(contract)
  const toolbar = page.locator(".document-actions")
  await toolbar.getByRole("button", { name: "Chat", exact: true }).click()
  const chat = page.getByRole("region", { name: "Chat", exact: true })
  const details = chat.locator("details.document-chat-processing")
  const summary = details.locator("summary").filter({ hasText: "On this server" })
  await summary.click()
  await details.getByText(origin, { exact: true }).waitFor()
  const amount = async key => {
    const label = await details.locator(`[data-bytes="${key}"]`).innerText()
    assert.match(label, /^[\d,]+ bytes?$/)
    return Number(label.replaceAll(",", "").split(" ")[0])
  }
  assert.equal(await amount("request"), 0)
  const composer = chat.getByRole("textbox")
  const question = '  Покажи этот пункт "Scope" 🧾\n' + "Поставка £100. ".repeat(50) + "  "
  const send = chat.getByRole("button", { name: "Send message", exact: true })
  await composer.fill("Show this clause")
  const target = page.locator(".outline-item").filter({ hasText: "Scope and deliverables" })
  await target.click()
  const plainBytes = await amount("request")
  assert.equal(sends.length, 0)
  await send.click()
  await chat.locator('[data-author="assistant"]').first().waitFor()
  assert.deepEqual(Object.keys(JSON.parse(sends[0])).sort(), ["action", "conversation", "id", "revision", "text"])
  assert.equal(sends[0].length, plainBytes)
  await chat.getByText("Attach a clause or include its number in your question.", { exact: true }).waitFor()
  await composer.fill(question)
  const unattached = await amount("request")
  const attach = chat.getByRole("button", { name: /^Attach clause .*Scope and deliverables/i })
  const remove = chat.getByRole("button", { name: "Remove attached clause" })
  await attach.click()
  assert(await amount("request") > unattached)
  await remove.click()
  assert.equal(await amount("request"), unattached)
  await attach.click()
  await page.locator(".outline-item").filter({ hasText: "Fees and payment" }).click()
  await chat.locator(".document-chat-scope").filter({ hasText: /Revision 1.*Scope and deliverables/ }).waitFor()
  assert.equal(await amount("message"), Buffer.byteLength(question.trim()))
  assert.equal(await amount("external"), 0)
  const requestBytes = await amount("request")
  assert.equal(sends.length, 1)

  await send.click()
  await chat.getByRole("alert").waitFor()
  assert.equal(await composer.inputValue(), question)
  assert.equal(sends.length, 2)
  assert.equal(sends[1].length, requestBytes)
  const input = JSON.parse(sends[1])
  assert.deepEqual(Object.keys(input).sort(), ["action", "clause", "conversation", "id", "quoteHead", "revision", "text"])
  assert.equal(input.quoteHead, 1)
  assert.equal(input.text, question.trim())
  assert.equal(input.clause, await target.getAttribute("data-move-clause"))
  assert.equal(input.revision, 1)
  assert(input.id)
  await send.click()
  await chat.locator('[data-author="assistant"]').filter({ hasText: "Scope and deliverables" }).waitFor()
  assert.equal(await chat.getByRole("listitem").count(), 4)
  assert.equal(await composer.inputValue(), "")
  assert.equal(await remove.count(), 0)
  assert.equal(sends.length, 3)
  assert.deepEqual(sends[2], sends[1])
  await summary.waitFor()
  assert.equal(await amount("request"), 0)

  await chat.getByRole("button", { name: /^Attach clause .*Fees and payment/i }).click()
  await composer.fill("Show this clause")
  await page.getByTestId("canvas").locator(".tiptap .clause-body p").first().click()
  await page.keyboard.insertText("A later saved revision.")
  await chat.getByRole("alert").filter({ hasText: "revision 2" }).waitFor()
  assert(await send.isDisabled())
  await composer.press("Control+Enter")
  await remove.click()
  assert(await send.isEnabled())
  assert.equal(await composer.inputValue(), "Show this clause")
  assert.equal(sends.length, 3)

  await page.goto(origin + "/workspace")
  await chooseLanguage(page, "ru")
  await page.getByRole("heading", { name: "Организации", level: 1, exact: true }).waitFor()
  await page.setViewportSize({ width: 834, height: 1112 })
  await page.goto(contract)
  await toolbar.getByRole("button", { name: "Чат", exact: true }).tap()
  const russian = page.getByRole("region", { name: "Чат", exact: true })
  const preview = russian.locator("details.document-chat-processing")
  await preview.locator("summary").filter({ hasText: "На этом сервере" }).tap()
  await preview.getByText(origin, { exact: true }).waitFor()
  assert.match(await preview.locator('[data-bytes="external"]').innerText(), /^0\s+байт/)
  assert(await preview.evaluate(panel => panel.scrollWidth <= panel.clientWidth))
  assert.equal(await russian.getByRole("listitem").count(), 4)
  await russian.getByRole("button", { name: /^Прикрепить пункт /i }).tap()
  await russian.getByRole("button", { name: "Убрать прикреплённый пункт" }).tap()
  assert.equal(sends.length, 3)
  assert.deepEqual(unexpected, [])
} finally {
  await Promise.all([browser.close(), pool.end()])
}
