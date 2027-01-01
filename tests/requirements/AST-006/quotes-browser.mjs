// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { chromium } from "playwright"
import { Pool } from "pg"
import { saveAiPolicy, readAiPolicy } from "../../../src/server/ai-policy.ts"
import { createContract, saveContract } from "../../../src/server/contracts.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { selectWords } from "../../browser/quote-selection.mjs"

const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 950 } })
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
  assert(await saveAiPolicy(pool, scope, 0, {
    enabled: true, provider: "openai", projectIds: [scope.projectId], purposes: ["chat"],
    fields: ["question", "clause", "history"], maxBytes: 8192, retentionDays: 30, monthlyPence: 500, runPence: 50,
  }))
  const contract = home + "/projects/" + scope.projectId + "/contracts/" + scope.contractId
  await page.goto(contract)
  const openChat = () => page.locator(".document-actions").getByRole("button", { name: "Chat", exact: true }).click()
  await openChat()
  const chat = page.getByRole("region", { name: "Chat", exact: true })
  const button = name => chat.getByRole("button", { name, exact: true })
  await button("Ask OpenAI").click()
  const editor = page.getByTestId("canvas").locator(".tiptap")
  const select = (clause, start, length) => selectWords(editor, clause, start, length)
  const question = chat.getByRole("textbox", { name: "Your request" })
  const quote = button("Quote selection")
  const preview = button("Preview request")
  const approve = button("Send to OpenAI")
  const attached = chat.getByRole("group", { name: "Quoted wording" })
  await question.fill("Compare these")
  await select("services", 0, 9)
  await quote.waitFor()
  await preview.click()
  await approve.waitFor()
  await chat.locator("summary").click()
  assert.doesNotMatch(await chat.locator("details").innerText(), /five days|Keep private|"quotes"|"agreement"/)
  await quote.click()
  await chat.getByText("This passage is already attached.").waitFor()
  assert.equal(await approve.count(), 0)
  await select("services", 22, 12)
  await quote.click()
  await select("services", 11, 9)
  await quote.click()
  await select("payment", 6, 8)
  await quote.click()
  assert.equal(await attached.locator("blockquote").count(), 4)
  await button("Remove quote 2").press("Enter")
  assert.deepEqual(await attached.locator("blockquote").allTextContents(), ["five days", "five days", "ten days"])
  assert.equal(await question.inputValue(), "Compare these")
  await button("Pin quote 1").click()
  await button("Pin quote 3").click()
  await page.getByRole("separator", { name: "Resize reference inspector" }).press("Home")
  await attached.getByText("3 quotes included · Revision 2").waitFor()
  assert(await attached.evaluate(node => node.scrollWidth <= node.clientWidth))
  await page.getByRole("separator", { name: "Resize reference inspector" }).press("Enter")
  await preview.click()
  await approve.waitFor()
  await chat.locator("summary").click()
  assert.doesNotMatch(await chat.locator("details").innerText(), /Keep private|Allow ten days|"previous"|"agreement"/)
  await button("Omit quote 1 once").click()
  assert.equal(await approve.count(), 0)
  await button("Include quote 1 now").click()
  await preview.click()
  await approve.waitFor()
  const held = Promise.withResolvers()
  const saving = Promise.withResolvers()
  await page.route(contract, async route => {
    if (route.request().method() === "POST") {
      saving.resolve()
      await held.promise
    }
    await route.continue()
  })
  await editor.locator(".clause-body p").first().click()
  await page.keyboard.insertText("Updated.")
  await saving.promise
  try {
    assert.equal(await approve.count(), 0)
    assert(await preview.isDisabled())
  } finally {
    held.resolve()
  }
  await button("Use revision 2 for this question").waitFor()
  assert.equal(await approve.count(), 0)
  assert(await preview.isDisabled())
  await button("Use revision 2 for this question").click()
  assert.equal((await readAiPolicy(pool, scope)).spentPence, 0)
  await preview.click()
  await approve.click()
  await chat.getByText("Three passages received.").waitFor()
  assert.deepEqual(await attached.locator("blockquote").allTextContents(), ["five days", "ten days"])
  await question.fill("Follow-up")
  assert(await preview.isDisabled())
  await button("Omit quote 1 once").click()
  await attached.getByRole("button", { name: "Quote 1 · § 2" }).waitFor()
  await button("Omit quote 1 once").click()
  await preview.click()
  await approve.waitFor()
  await chat.locator("summary").click()
  assert.doesNotMatch(await chat.locator("details").innerText(), /five days|ten days|"quotes"|"previous"/)
  await page.reload()
  await openChat()
  await chat.getByText("Three passages received.").waitFor()
  const links = chat.getByRole("button", { name: /Quote [123] · § [12] · Revision 2/ })
  assert.equal(await links.count(), 3)
  await button("Search this conversation").click()
  const find = chat.getByRole("searchbox")
  await find.fill("five days")
  assert.equal(await links.count(), 0, "never search the undisclosed source text")
  await find.fill("services")
  assert.equal(await links.count(), 0, "never search the stored clause identifier")
  await find.fill("§ 1")
  assert.equal(await links.count(), 3, "keep the complete exchange")
  assert.equal(await chat.locator("[data-search-citation]").count(), 2)
  await button("Next matching source").click()
  assert(await links.nth(0).evaluate(node => node === document.activeElement))
  await chat.getByText("Source 1 of 2").waitFor()
  await button("Previous matching source").click()
  assert(await links.nth(1).evaluate(node => node === document.activeElement))
  await chat.getByText("Source 2 of 2").waitFor()
  await find.fill("Quote 2 · § 1 · Revision 2")
  await chat.getByText("1 matching source", { exact: true }).waitFor()
  assert.equal(await chat.locator("[data-search-citation]").count(), 1)
  await find.press("Enter")
  assert(await links.nth(1).evaluate(node => node === document.activeElement))
  const [source] = await Promise.all([page.context().waitForEvent("page"), links.nth(1).press("Enter")])
  const mark = source.locator("mark.saved-quote-highlight")
  await mark.waitFor()
  assert.equal(await mark.textContent(), "five days")
  assert.equal(await mark.evaluate(node => node.previousSibling.textContent), "five days, ")
  assert.equal(source.url(), contract + "?revision=2&clause=services&from=12&to=21")
  assert.equal((await page.request.get(contract + "?revision=2&clause=services&from=12&to=300")).status(), 404)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
