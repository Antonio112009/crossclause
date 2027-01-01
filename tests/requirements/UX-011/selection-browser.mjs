// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { chromium } from "playwright"
import { Pool } from "pg"
import { saveAiPolicy, readAiPolicy } from "../../../src/server/ai-policy.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { chooseLanguage } from "../../browser/account-menu.mjs"
import { selectWords } from "../../browser/quote-selection.mjs"

const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 950 }, hasTouch: true })
  await enrolFirstSession(page, { origin: process.env.CROSSCLAUSE_URL, email: "owner@example.test", password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD })
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const home = page.url()
  const scope = { organisationId: home.split("/").at(-1), actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID,
    projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Compare terms"))
  assert(await createContract(pool, scope, "Printing agreement"))
  const paragraph = text => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] })
  const clauses = { services: paragraph("five days, five days. Keep private."), payment: paragraph("Allow ten days for payment.") }
  assert.equal((await saveContract(pool, scope, {
    base: 1, requestId: randomUUID(), draft: { order: ["services", "payment"], clauses },
  })).status, "saved")
  const policy = {
    enabled: true, provider: "openai", projectIds: [scope.projectId], purposes: ["chat"],
    fields: ["question", "clause", "history"], maxBytes: 8192, retentionDays: 30, monthlyPence: 500, runPence: 50,
  }
  assert(await saveAiPolicy(pool, scope, 0, policy))
  const contract = home + "/projects/" + scope.projectId + "/contracts/" + scope.contractId
  page.setDefaultTimeout(6000)
  const sent = []
  let release = Promise.withResolvers()
  let unavailable = false
  await page.route(contract + "/chat", async route => {
    const { action } = route.request().postDataJSON()
    if (action === "send") sent.push(action)
    if (action === "open") {
      if (unavailable) return route.abort()
      await release.promise
    }
    await route.continue()
  })
  await page.goto(contract)
  const editor = page.getByTestId("canvas").locator(".tiptap")
  const select = (clause, start, length) => selectWords(editor, clause, start, length)
  const chat = page.getByRole("region", { name: "Chat", exact: true })
  const button = name => chat.getByRole("button", { name, exact: true })
  const attached = chat.getByRole("group", { name: "Quoted wording" }).locator("blockquote")
  const question = chat.getByRole("textbox", { name: "Ask about this agreement", exact: true })
  const quote = page.getByRole("button", { name: "Quote in chat", exact: true })
  const ask = page.getByRole("button", { name: "Ask about selection", exact: true })
  const focused = node => node.evaluate(async el => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    return document.activeElement === el
  })
  await select("services", 0, 9)
  await quote.waitFor()
  await page.emulateMedia({ media: "print" })
  assert.equal(await quote.isVisible(), false)
  await page.emulateMedia({ media: "screen" })
  assert(await focused(editor))
  assert.equal(await chat.count(), 0)
  await page.keyboard.press("Alt+F10")
  assert(await focused(quote))
  await page.keyboard.press("Escape")
  await quote.waitFor({ state: "hidden" })
  assert(await focused(editor))
  assert.equal(await chat.count(), 0)

  await select("payment", 6, 8)
  try {
    const opening = page.waitForRequest(contract + "/chat")
    await quote.click()
    assert.deepEqual((await opening).postDataJSON(), { action: "open" })
    assert(await focused(editor))
    await select("services", 0, 9)
  } finally {
    release.resolve()
  }
  await attached.first().waitFor()
  assert.deepEqual(await attached.allTextContents(), ["ten days"])
  assert(await focused(editor))
  await quote.click()
  await attached.nth(1).waitFor()
  assert(await focused(editor))
  assert.equal(await page.evaluate(() => window.getSelection().toString()), "five days")
  await question.fill("Compare the terms")
  await select("services", 11, 9)
  await ask.click()
  await attached.nth(2).waitFor()
  assert(await focused(question))
  assert.equal(await question.inputValue(), "Compare the terms")
  await button("Remove quote 2").press("Enter")
  assert.deepEqual(await attached.allTextContents(), ["ten days", "five days"])

  await button("Ask OpenAI").click()
  const model = chat.getByRole("textbox", { name: "Your request" })
  await model.fill("What is promised?")
  await button("Preview request").click()
  const approve = button("Send to OpenAI")
  await approve.waitFor()
  assert.equal(await attached.count(), 0)
  await select("payment", 0, 5)
  await ask.click()
  await attached.waitFor()
  assert(await focused(model))
  assert.equal(await model.inputValue(), "What is promised?")
  assert.equal(await approve.count(), 0)
  assert.deepEqual(await attached.allTextContents(), ["Allow"])
  await button("Pin quote 1").click()
  await button("Omit quote 1 once").click()
  await select("payment", 0, 5)
  await ask.click()
  await page.getByText("This quote is omitted. Include it in chat first.").waitFor()
  await button("Include quote 1 now").waitFor()
  assert(await focused(editor))

  unavailable = true
  await page.goto(contract)
  await select("services", 0, 9)
  await ask.click()
  await page.getByText(/Could not attach the passage/).waitFor()
  unavailable = false
  const open = page.locator(".document-actions").getByRole("button", { name: "Chat", exact: true })
  await open.click()
  await button("Retry").click()
  await question.waitFor()
  assert.equal(await attached.count(), 0)

  await page.goto(contract)
  await select("services", 0, 9)
  release = Promise.withResolvers()
  try {
    await ask.click()
    await page.getByTestId("canvas").getByText("Opening your conversations…").waitFor()
    await page.keyboard.press("ArrowRight")
    await ask.waitFor({ state: "hidden" })
    await page.keyboard.press("Escape")
  } finally {
    release.resolve()
  }
  await open.click()
  await question.waitFor()
  assert.equal(await attached.count(), 0)

  await page.setViewportSize({ width: 834, height: 1000 })
  await page.goto(contract)
  await select("payment", 6, 8)
  await quote.tap()
  await page.getByText("Added to chat", { exact: true }).waitFor()
  assert(await quote.evaluate(node => {
    const bar = node.parentElement.getBoundingClientRect()
    const words = window.getSelection().getRangeAt(0).getBoundingClientRect()
    return bar.right <= window.innerWidth && bar.left > words.right
  }))
  assert(await focused(editor))
  assert(!await chat.isVisible())
  await ask.tap()
  await question.waitFor()
  assert(await focused(question))
  assert.deepEqual(await attached.allTextContents(), ["ten days"])

  // Question-only grants must not allow the sheet to bypass the model picker.
  assert(await saveAiPolicy(pool, scope, 1, { ...policy, fields: ["question"] }))
  await page.setViewportSize({ width: 1440, height: 950 })
  await page.goto(contract)
  await open.click()
  await button("Ask OpenAI").click()
  await model.fill("Private draft")
  await select("services", 0, 9)
  await ask.click()
  await page.getByText(/This model cannot receive quotes/).waitFor()
  assert.equal(await model.inputValue(), "Private draft")
  assert.equal(await attached.count(), 0)
  assert(await focused(editor))

  await page.goto(process.env.CROSSCLAUSE_URL + "/workspace")
  await chooseLanguage(page, "ru")
  await page.getByRole("heading", { name: "Организации", exact: true, level: 1 }).waitFor()
  await page.setViewportSize({ width: 834, height: 1000 })
  await page.goto(contract)
  await select("services", 0, 9)
  const askRu = page.getByRole("button", { name: "Спросить о выделенном", exact: true })
  await askRu.waitFor()
  // Tiptap schedules the fixture's editor focus on the following frame.
  assert(await focused(editor))
  await page.keyboard.press("Alt+F10")
  assert(await focused(page.getByRole("button", { name: "Цитировать в чате", exact: true })))
  await page.keyboard.press("Tab")
  assert(await focused(askRu))
  await page.keyboard.press("Enter")
  const input = page.getByRole("textbox", { name: "Задайте вопрос о договоре", exact: true })
  await input.waitFor()
  assert(await focused(input))
  assert.equal(await page.locator(".chat-quote blockquote").textContent(), "five days")
  assert.deepEqual(sent, [])
  assert.equal((await readContract(pool, scope)).revision, 2)
  assert.equal((await readAiPolicy(pool, scope)).spentPence, 0)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
