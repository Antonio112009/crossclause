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
  await source.close()
  const reuse = links.nth(1).locator("..").getByRole("button", { name: "Attach cited quote" })
  const keep = button("Use revision 2 for this question")
  const local = chat.getByRole("textbox", { name: "Ask about this agreement" })
  await local.fill("Show this quote")
  const lookup = page.waitForResponse(response => response.url() === contract + "/chat")
  await reuse.press("Enter")
  const result = await lookup
  const request = result.request().postDataJSON()
  assert.deepEqual(Object.keys(request).sort(), ["action", "conversation", "id", "index", "quoteHead"])
  assert.equal(request.index, 1)
  assert.equal(request.quoteHead, 3)
  assert.deepEqual(await result.json(), {
    kind: "quote", clause: "services", revision: 2, text: "five days", label: "§ 1", range: { from: 12, to: 21 }, wordingSize: 53,
  })
  await keep.waitFor()
  assert.equal(await local.inputValue(), "Show this quote")
  assert.deepEqual(await attached.locator("blockquote").allTextContents(), ["five days"])
  assert(await button("Send message").isDisabled())
  await reuse.click()
  await chat.getByText("This passage is already attached.").waitFor()
  // A historical citation supplies no surrounding clause for comparison.
  // Choosing the old revision must discard any tentative replacement.
  const update = button("Update all quotes to revision 3")
  assert(await update.isDisabled())
  await select("payment", 6, 8)
  await button("Use selection").click()
  assert(await update.isEnabled())
  await keep.click()
  assert.equal(await button("Undo replacement").count(), 0)
  const send = page.waitForRequest(request => request.url() === contract + "/chat" && request.postDataJSON().action === "send")
  await button("Send message").click()
  const sent = (await send).postDataJSON()
  assert.deepEqual(sent.quotes, [{ clause: "services", from: 12, to: 21 }])
  assert.equal(sent.revision, 2)
  assert.equal(sent.quoteHead, 3)
  await button("Ask OpenAI").click()
  await question.fill("Check only these words")
  await reuse.click()
  await keep.waitFor()
  assert(await preview.isDisabled())
  await keep.click()
  await preview.click()
  await approve.waitFor()
  const payload = chat.locator(".chat-model details")
  await payload.locator("summary").click()
  assert.deepEqual(JSON.parse(await payload.locator("p").last().textContent()), {
    question: "Check only these words", quotes: [{ clause: "1", text: "five days" }],
  })

  const short = { ...scope, contractId: randomUUID() }
  assert(await createContract(pool, short, "Short order"))
  const terms = { services: paragraph("five days five days"), payment: paragraph("ten days") }
  const save = (base, clauses) => saveContract(pool, short, {
    base, requestId: randomUUID(), draft: { order: Object.keys(clauses), clauses },
  })
  assert.equal((await save(1, terms)).status, "saved")
  const openShort = async () => {
    await page.goto(home + "/projects/" + short.projectId + "/contracts/" + short.contractId)
    await openChat()
    await button("Ask OpenAI").click()
    await question.fill("Compare these")
  }
  const attachAll = async () => {
    for (const [clause, start, length] of [["services", 0, 9], ["services", 10, 9], ["payment", 0, 8]]) {
      await select(clause, start, length)
      await quote.click()
    }
    await button("Pin quote 3").click()
  }
  await openShort()
  await attachAll()
  const restricted = chat.getByText(/These quotes cover the whole agreement/)
  await restricted.waitFor()
  assert(await preview.isDisabled())
  await button("Omit quote 3 once").click()
  await preview.click()
  await approve.waitFor()
  await button("Include quote 1 now").click()
  assert.equal(await approve.count(), 0)
  assert(await preview.isDisabled())
  const { policy, version } = await readAiPolicy(pool, short)
  assert(await saveAiPolicy(pool, short, version, { ...policy, fields: [...policy.fields, "document"] }))
  await openShort()
  await attachAll()
  await preview.click()
  const whole = "The selection includes the entire agreement."
  await chat.getByText(whole).waitFor()
  await approve.click()
  await chat.getByText("Three passages received.").waitFor()
  await button("Request details").click()
  await chat.getByText(whole).waitFor()

  // An older source can be partial in today's agreement but complete in its
  // own revision. Restoring an omitted quote must revoke the historical choice.
  assert.equal((await save(2, { ...terms, acceptance: paragraph("Proof required.") })).status, "saved")
  await openShort()
  const cite = chat.getByRole("button", { name: "Attach cited quote" })
  for (let i = 0; i < 3; i++) {
    await cite.nth(i).click()
    await attached.locator("blockquote").nth(i).waitFor()
  }
  const refresh = chat.getByText(/Sending the entire agreement requires the latest revision/)
  await refresh.waitFor()
  assert.equal(await keep.count(), 0)
  assert(await preview.isDisabled())
  await button("Pin quote 3").click()
  await button("Omit quote 3 once").click()
  await keep.click()
  await preview.click()
  await approve.waitFor()
  await button("Include quote 1 now").click()
  await refresh.waitFor()
  assert.equal(await keep.count(), 0)
  assert.equal(await approve.count(), 0)
  assert(await preview.isDisabled())
  await button("Pin quote 1").click()
  await button("Omit quote 1 once").click()
  await keep.waitFor()
  assert(await preview.isDisabled())
  await keep.click()
  assert(await preview.isEnabled())
} finally {
  await Promise.all([browser.close(), pool.end()])
}
