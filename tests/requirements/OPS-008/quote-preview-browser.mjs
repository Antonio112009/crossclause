// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { readAiPolicy, saveAiPolicy } from "../../../src/server/ai-policy.ts"
import { createContract, saveContract } from "../../../src/server/contracts.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { selectWords } from "../../browser/quote-selection.mjs"

const origin = process.env.CROSSCLAUSE_URL
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 950 } })
  page.setDefaultTimeout(7000)
  await enrolFirstSession(page, { origin, email: "owner@example.test", password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD })
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const scope = { organisationId: page.url().split("/").at(-1), actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID,
    projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Local terms"))
  assert(await createContract(pool, scope, "Printing agreement"))
  const paragraph = text => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] })
  const clauses = { services: paragraph("five days, five days. Private."), payment: paragraph("Allow ten days for payment.") }
  assert.equal((await saveContract(pool, scope, {
    base: 1, requestId: randomUUID(), draft: { order: ["services", "payment"], clauses },
  })).status, "saved")
  assert(await saveAiPolicy(pool, scope, 0, {
    enabled: true, provider: "openai", projectIds: [scope.projectId], purposes: ["chat"],
    fields: ["question", "clause"], maxBytes: 8192, retentionDays: 30, monthlyPence: 500, runPence: 50,
  }))
  const contract = page.url() + "/projects/" + scope.projectId + "/contracts/" + scope.contractId
  const sends = [], external = []
  page.on("request", request => {
    if (new URL(request.url()).origin !== origin) external.push(request.url())
  })
  await page.route(contract + "/chat", async route => {
    if (route.request().postDataJSON().action !== "send") return route.continue()
    sends.push(route.request().postDataBuffer())
    if (sends.length !== 1) return route.continue()
    assert.equal((await route.fetch({ maxRedirects: 0 })).status(), 200)
    await route.abort()
  })
  await page.goto(contract)
  await page.locator(".document-actions").getByRole("button", { name: "Chat", exact: true }).click()
  const chat = page.getByRole("region", { name: "Chat", exact: true })
  const button = name => chat.getByRole("button", { name, exact: true })
  const editor = page.getByTestId("canvas").locator(".tiptap")
  const attached = chat.getByRole("group", { name: "Quoted wording" })
  const quote = button("Quote selection")
  const submit = button("Send message")
  const question = chat.getByRole("textbox", { name: "Ask about this agreement", exact: true })
  await question.waitFor()
  await selectWords(editor, "services", 11, 9)
  await quote.waitFor()
  assert.equal(await attached.count(), 0)
  await quote.click()
  await button("Show this quote").waitFor()
  await button("Pin quote 1").click()
  await selectWords(editor, "payment", 6, 8)
  await quote.click()
  await button("Pin quote 2").click()
  await button("Compare these quotes").click()
  assert.equal(await question.inputValue(), "Compare these quotes")
  await button("Ask OpenAI").click()
  await button("Copy my local question").click()
  assert.equal(await attached.count(), 0)
  assert.equal(await chat.getByRole("textbox", { name: "Your request" }).inputValue(), "Compare these quotes")
  await button("Local assistant").click()
  await button("New conversation").click()
  await chat.getByLabel("Conversation name", { exact: true }).fill("Another session")
  await button("Start conversation").click()
  const picker = chat.getByRole("combobox", { name: "Conversation", exact: true })
  await picker.locator("option:checked").filter({ hasText: "Another session" }).waitFor({ state: "attached" })
  assert.equal(await attached.count(), 0)
  await picker.selectOption({ label: "Agreement conversation" })
  assert.deepEqual(await attached.locator("blockquote").allTextContents(), ["five days", "ten days"])
  const details = chat.locator(".document-chat-processing")
  const bytes = async key => Number((await details.locator('[data-bytes="' + key + '"]').innerText()).split(" ")[0])
  await details.locator("summary").click()
  await question.fill("  Покажи цитату  ")
  const both = await bytes("request")
  await button("Omit quote 2 once").click()
  const one = await bytes("request")
  assert(one < both)
  assert.equal(await bytes("external"), 0)
  assert.equal(sends.length, 0)
  await submit.click()
  await chat.getByRole("alert").waitFor()
  assert.equal(sends[0].length, one)
  const sent = JSON.parse(sends[0])
  assert.deepEqual(sent.quotes, [{ clause: "services", from: 12, to: 21 }])
  assert.equal(sent.quoteHead, 2)
  assert.doesNotMatch(sends[0].toString(), /five days|ten days|payment|Private/)
  assert.equal(await question.inputValue(), "  Покажи цитату  ")
  await button("Ask OpenAI").click()
  assert.equal(await chat.getByRole("alert").count(), 0)
  await button("Local assistant").click()
  assert.equal(await question.inputValue(), "  Покажи цитату  ")
  await button("Include quote 1 now").waitFor()
  await submit.click()
  const replies = chat.locator('[data-author="assistant"]')
  await replies.first().waitFor()
  assert.equal(await replies.count(), 1)
  assert.deepEqual(sends[0], sends[1])
  assert.doesNotMatch(await replies.first().innerText(), /ten days/)
  await attached.getByText("2 quotes included · Revision 2").waitFor()
  await button("Compare these quotes").click()
  await editor.locator(".clause-body p").first().click()
  await page.keyboard.insertText("Updated.")
  await button("Use revision 2 for this question").waitFor()
  assert(await submit.isDisabled())
  await question.press("Control+Enter")
  assert.equal(sends.length, 2)
  await button("Use revision 2 for this question").click()
  await submit.click()
  await replies.nth(1).waitFor()
  assert.match(await replies.nth(1).innerText(), /five.*→.*ten/)
  await page.waitForFunction(() => {
    const result = document.querySelector(".document-chat-messages > li:last-child")
    return result && result.getBoundingClientRect().top >= result.parentElement.getBoundingClientRect().top
  })
  assert.equal(JSON.parse(sends[2]).revision, 2)
  assert.equal(JSON.parse(sends[2]).quoteHead, 3)
  await button("Use revision 2 for this question").waitFor()
  await button("Omit quote 1 once").click()
  await button("Omit quote 1 once").click()
  await question.fill("Show this clause")
  await submit.click()
  await replies.nth(2).waitFor()
  assert.match(await replies.nth(2).innerText(), /Attach a clause/)
  assert.deepEqual(Object.keys(JSON.parse(sends[3])).sort(), ["action", "conversation", "id", "revision", "text"])
  assert.equal((await readAiPolicy(pool, scope)).spentPence, 0)
  assert.deepEqual(external, [])
} finally {
  await Promise.all([browser.close(), pool.end()])
}
