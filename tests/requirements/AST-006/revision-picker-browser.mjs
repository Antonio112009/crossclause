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
  const deadline = "Pay within ten days."
  const clauses = { services: paragraph("Dispatch in five days. Allow 2 days for review."), payment: {
    type: "doc", content: [...paragraph(deadline).content, ...paragraph(deadline).content],
  } }
  assert.equal((await saveContract(pool, scope, {
    base: 1, requestId: randomUUID(), draft: { order: ["services", "payment"], clauses },
  })).status, "saved")
  const saveLatest = async base => {
    const draft = { order: ["payment"], clauses: { payment: paragraph("Latest terms " + base + ".") } }
    assert.equal((await saveContract(pool, scope, { base, requestId: randomUUID(), draft })).status, "saved")
  }
  await saveLatest(2)
  const policy = {
    enabled: true, provider: "openai", projectIds: [scope.projectId], purposes: ["chat"],
    fields: ["question", "clause"], maxBytes: 8192, retentionDays: 30, monthlyPence: 500, runPence: 50,
  }
  assert(await saveAiPolicy(pool, scope, 0, policy))
  const contract = home + "/projects/" + scope.projectId + "/contracts/" + scope.contractId
  page.setDefaultTimeout(7000)
  const calls = []
  await page.route(contract + "/chat", route => {
    const body = route.request().postDataJSON()
    if (body.action !== "open") calls.push(body)
    return route.continue()
  })
  const openChat = async () => {
    await page.goto(contract)
    await page.locator(".document-actions").getByRole("button", { name: "Chat", exact: true }).click()
  }
  await openChat()
  const chat = page.getByRole("region", { name: "Chat", exact: true })
  const button = name => chat.getByRole("button", { name, exact: true })
  const editor = page.getByTestId("canvas").locator(".tiptap")
  const question = chat.getByRole("textbox", { name: "Ask about this agreement" })
  const plus = button("Add reference")
  const picker = page.getByRole("dialog", { name: "Add reference" })
  const search = picker.getByRole("searchbox")
  const source = picker.getByRole("link", { name: "Open saved wording" })
  const focus = element => element.evaluate(node => document.activeElement === node)
  const errors = []
  page.on("pageerror", error => errors.push(error.message))
  const revision = picker.getByRole("combobox", { name: "Saved revision" })
  const keep = button("Use revision 2 for this question")
  const send = button("Send message")
  const preview = button("Preview request")
  const approve = button("Send to OpenAI")
  const inspect = async phrase => {
    await search.fill(phrase)
    await picker.getByRole("button").filter({ hasText: phrase }).first().waitFor()
    await search.press("Enter")
    await source.waitFor()
  }
  const addClause = picker.getByRole("button", { name: "Attach whole clause" })
  const paragraphButton = number => picker.getByRole("button", { name: "Paragraph " + number, exact: true })
  const quote = picker.getByRole("button", { name: "Add quote" })

  // No previous answer has cited the removed clause. Clause 1 is now payment.
  await question.fill("Show this clause")
  await plus.click()
  await search.fill("Dispatch")
  await picker.getByText("No matching clauses.").waitFor()
  await revision.selectOption("2")
  await picker.getByText(/Dispatch in five days/).first().waitFor()
  assert.equal(await search.inputValue(), "Dispatch")
  assert(await picker.evaluate(el => el.scrollWidth <= el.clientWidth))
  if (process.env.CROSSCLAUSE_TEST_PANEL_CAPTURE) await picker.screenshot({ path: process.env.CROSSCLAUSE_TEST_PANEL_CAPTURE + "earlier.png" })
  await search.press("Enter")
  await source.waitFor()
  assert.match(await source.getAttribute("href"), /revision=2&clause=services$/)
  await addClause.click()
  await keep.waitFor()
  assert(await send.isDisabled())
  assert.equal(calls.length, 0)
  await keep.click()
  await send.click()
  const reply = chat.locator('[data-author="assistant"]').first()
  await reply.getByRole("button").filter({ hasText: /revision 2/i }).waitFor()
  assert.match(await reply.innerText(), /Dispatch in five days/)
  assert.doesNotMatch(await reply.innerText(), /Latest terms/)
  assert.equal(calls[0].revision, 2)
  assert.equal(calls[0].quoteHead, 3)
  assert.equal(calls[0].clause, "services")

  await button("Ask OpenAI").click()
  const model = chat.getByRole("textbox", { name: "Your request" })
  await model.fill("Compare these")
  assert(await preview.isDisabled(), "an earlier local reply cannot supply the model's subject")
  await chat.getByText(/Which wording do you mean/).waitFor()
  const standalone = "Compare dispatch on payment and on approval"
  await model.fill(standalone)
  await preview.click()
  await approve.waitFor()
  await selectWords(editor, "payment", 0, 6)
  await model.evaluate(el => el.setSelectionRange(8, 8))
  await model.press("@")
  await picker.getByRole("button", { name: "Selected wording" }).waitFor()
  await revision.selectOption("2")
  await picker.getByText(/Dispatch in five days/).first().waitFor()
  assert.equal(await picker.getByRole("button", { name: "Selected wording" }).count(), 0)
  await page.keyboard.press("Escape")
  await picker.waitFor({ state: "hidden" })
  assert(await focus(model))
  assert.equal(await model.evaluate(el => el.selectionStart), 8)
  assert.equal(await model.inputValue(), standalone)
  assert(await approve.isVisible())

  // The editor also polls other actions on this URL. Intercept exactly the
  // revision read, even if an unrelated request arrives during this test.
  const lookup = JSON.stringify([scope.organisationId, scope.projectId, scope.contractId, 2, 3])
  const historicalRead = request => request.url() === contract && request.method() === "POST" &&
    !!request.headers()["next-action"] && request.postData() === lookup

  // Switch back before a slow historical lookup returns. Late wording
  // cannot replace the latest results or invalidate an approved preview.
  const hold = Promise.withResolvers()
  const delayRead = async route => {
    if (!historicalRead(route.request())) return route.continue()
    const response = await route.fetch()
    await hold.promise
    await route.fulfill({ response })
  }
  await page.route(contract, delayRead)
  await plus.click()
  const received = page.waitForResponse(response => historicalRead(response.request()))
  await revision.selectOption("2")
  try {
    await picker.getByText(/Loading revision 2/).waitFor()
    await revision.selectOption("3")
  } finally {
    hold.resolve()
  }
  await (await received).finished()
  await page.unroute(contract, delayRead)
  await inspect("Latest terms")
  assert.match(await source.getAttribute("href"), /revision=3&clause=payment$/)
  await page.keyboard.press("Escape")
  await picker.waitFor({ state: "hidden" })
  assert(await approve.isVisible())

  // Load the old source only on demand. While it is unavailable, never
  // display current results as though they came from revision 2.
  await plus.click()
  const failRead = route => historicalRead(route.request()) ?
    route.fulfill({ status: 503, contentType: "text/plain", body: "Revision unavailable" }) : route.continue()
  await page.route(contract, failRead)
  const failed = page.waitForResponse(response => historicalRead(response.request()))
  await revision.selectOption("2")
  assert.equal((await failed).status(), 503)
  await picker.getByRole("alert").waitFor()
  await page.unroute(contract, failRead)
  assert.doesNotMatch(await picker.innerText(), /Latest terms|Dispatch/)
  await picker.getByRole("button", { name: "Retry" }).click()
  await inspect("Dispatch")
  await addClause.click()
  await keep.waitFor()
  assert.equal(await approve.count(), 0)
  await model.fill("Compare these")
  assert(await preview.isDisabled())
  await keep.click()
  await preview.click()
  await approve.waitFor()
  await chat.locator("summary").click()
  assert.match(await chat.locator("details").innerText(), /Dispatch in five days/)
  assert.doesNotMatch(await chat.locator("details").innerText(), /Latest terms|Pay within/)
  await plus.click()
  assert.equal(await revision.count(), 0)
  await inspect("Pay within")
  await addClause.click()
  await chat.getByText(/Remove the attachments missing from revision 3/).waitFor()
  assert.equal(await keep.count(), 0)
  assert(await preview.isDisabled())
  const action = (id, name) => chat.locator('[data-clause-id="' + id + '"]').getByRole("button", { name, exact: true })
  await action("payment", "Pin in this chat").click()
  await action("payment", "Omit once").click()
  await keep.click()
  await action("services", "Pin in this chat").click()
  assert(await preview.isEnabled())
  await action("services", "Omit once").click()
  await plus.click()
  await search.waitFor()
  assert.equal(await revision.count(), 0)
  await page.keyboard.press("Escape")
  await action("payment", "Include now").click()
  assert(await preview.isDisabled(), "a decision about services must not authorise historical payment wording")
  await keep.waitFor()
  await button("Remove attached clause").first().click()
  await button("Remove attached clause").click()

  // Repeated paragraphs have distinct positions in the original document.
  await plus.click()
  await revision.selectOption("2")
  await inspect("Pay within")
  await paragraphButton(2).click()
  assert.equal(await picker.locator("blockquote").innerText(), deadline)
  const [sourceTab] = await Promise.all([page.waitForEvent("popup"), source.click()])
  const mark = sourceTab.locator("mark.saved-quote-highlight")
  await mark.waitFor()
  assert.equal(await mark.textContent(), deadline)
  assert.equal(sourceTab.url(), contract + "?revision=2&clause=payment&from=23&to=43")
  await sourceTab.close()
  await quote.click()
  await keep.click()
  await preview.click()
  await approve.waitFor()
  await plus.click()
  await inspect("Pay within")
  await paragraphButton(1).click()
  await quote.click()
  await keep.waitFor()
  assert.equal(await approve.count(), 0)
  assert(await preview.isDisabled())
  await keep.click()
  await preview.click()
  await approve.waitFor()
  await chat.locator("summary").click()
  const payload = JSON.parse(await chat.locator("details p").last().textContent())
  assert.deepEqual(payload, { question: "Compare these", quotes: [
    { clause: "2", text: deadline }, { clause: "2", text: deadline },
  ] })
  await plus.click()
  await inspect("Dispatch")
  await paragraphButton(1).click()
  await quote.click()
  await chat.getByText(/Sending the entire agreement requires the latest revision/).waitFor()
  assert.equal(await keep.count(), 0)
  assert(await preview.isDisabled())

  // Long autosave histories still allow a direct jump by revision number.
  await page.goto(home)
  for (let i = 3; i < 16; i++) await saveLatest(i)
  await openChat()
  await plus.click()
  await revision.selectOption("other")
  const number = picker.getByRole("spinbutton", { name: "Revision number" })
  assert(await picker.evaluate(el => el.scrollWidth <= el.clientWidth))
  await number.fill("17")
  assert(await picker.getByRole("button", { name: "Load", exact: true }).isDisabled())
  await number.fill("2")
  await number.press("Enter")
  await inspect("Dispatch")
  await addClause.click()
  await keep.waitFor()
  assert.equal(calls.length, 1)
  assert.equal((await readAiPolicy(pool, scope)).spentPence, 0)
  assert.deepEqual(errors, [])
} finally {
  await Promise.all([browser.close(), pool.end()])
}
