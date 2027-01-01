// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { isDeepStrictEqual } from "node:util"
import { chromium } from "playwright"
import { Pool } from "pg"
import { saveAiPolicy, readAiPolicy } from "../../../src/server/ai-policy.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { openDocumentConversations } from "../../../src/server/document-conversations.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { selectWords } from "../../browser/quote-selection.mjs"

const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 950 }, hasTouch: true })
  const errors = []
  page.on("pageerror", error => errors.push(error.message))
  await enrolFirstSession(page, { origin: process.env.CROSSCLAUSE_URL, email: "owner@example.test", password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD })
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const home = page.url()
  const scope = { organisationId: home.split("/").at(-1), actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID,
    projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Delivery"))
  assert(await createContract(pool, scope, "Printing agreement"))
  const paragraph = text => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] })
  const clauses = { services: paragraph("five days, five days. Keep private."), payment: paragraph("Allow ten days for payment.") }
  assert.equal((await saveContract(pool, scope, {
    base: 1, requestId: randomUUID(), draft: { order: ["services", "payment"], clauses },
  })).status, "saved")
  assert(await saveAiPolicy(pool, scope, 0, {
    enabled: true, provider: "openai", projectIds: [scope.projectId], purposes: ["chat"],
    fields: ["question"], maxBytes: 8192, retentionDays: 30, monthlyPence: 500, runPence: 50,
  }))
  const contract = home + "/projects/" + scope.projectId + "/contracts/" + scope.contractId
  const firstLoad = Promise.withResolvers()
  const posts = []
  const unexpected = []
  // Both reads can race session creation. Check their complete arguments so
  // even an extra field on a background read fails the privacy assertion.
  const { organisationId, projectId, contractId, actorId } = scope
  const reads = [
    [{ organisationId, projectId, contractId }, actorId, { action: "read" }],
    [organisationId, projectId, contractId, actorId, { action: "impact", revision: 2 }],
  ]
  const inspectAction = request => {
    if (request.url() !== contract || request.method() !== "POST") return
    const action = request.headers()["next-action"]
    try {
      const args = request.postDataJSON()
      if (action && reads.some(read => isDeepStrictEqual(args, read))) return
    } catch { /* Unexpected non-JSON body. Keep private text out of the log. */ }
    unexpected.push(action ?? "unknown POST")
  }
  page.on("request", inspectAction)
  let loseReply = true
  await page.route(contract + "/chat", async route => {
    const data = route.request().postDataJSON()
    posts.push(data)
    if (data.action === "open") await firstLoad.promise
    if (data.action === "start" && loseReply) {
      loseReply = false
      const response = await route.fetch({ maxRedirects: 0 })
      assert.equal(response.status(), 200)
      return route.abort()
    }
    await route.continue()
  })
  await page.goto(contract)
  page.setDefaultTimeout(7000)
  const editor = page.getByTestId("canvas").locator(".tiptap")
  const start = page.getByRole("button", { name: "New conversation with selection", exact: true })
  const chat = page.getByRole("region", { name: "Chat", exact: true })
  const button = name => chat.getByRole("button", { name, exact: true })
  const title = chat.getByRole("textbox", { name: "Conversation name" })
  const submit = button("Start conversation")
  const local = chat.getByRole("textbox", { name: "Ask about this agreement" })
  const sessions = chat.getByRole("combobox", { name: "Conversation", exact: true })
  const selected = chat.getByRole("group", { name: "Quoted wording" }).locator("blockquote")
  const preview = chat.getByRole("form", { name: "New conversation" }).locator("blockquote")
  const focus = locator => locator.evaluate(async element => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    return document.activeElement === element
  })
  const begin = async () => {
    await selectWords(editor, "services", 11, 9)
    await start.click()
    await title.waitFor()
    assert.equal(await preview.textContent(), "five days")
  }

  // Only the explicit action captures a source. The caret can move during first load.
  await selectWords(editor, "services", 11, 9)
  await start.waitFor()
  assert(await focus(editor))
  if (process.env.CROSSCLAUSE_TEST_PANEL_CAPTURE) await page.getByRole("group", { name: "Selection actions" })
    .screenshot({ path: process.env.CROSSCLAUSE_TEST_PANEL_CAPTURE + "start-actions.png" })
  await page.keyboard.press("Alt+F10")
  await page.keyboard.press("Tab")
  await page.keyboard.press("Tab")
  assert(await focus(start))
  assert.deepEqual(posts, [])
  try {
    const opened = page.waitForRequest(contract + "/chat")
    await start.press("Enter")
    await opened
    await selectWords(editor, "payment", 6, 8)
  } finally {
    firstLoad.resolve()
  }
  await title.waitFor()
  assert(await focus(title))
  assert.equal(await title.inputValue(), "")
  assert.equal(await preview.textContent(), "five days")
  await title.press("Escape")
  await local.waitFor()
  assert.deepEqual(posts, [{ action: "open" }])
  assert.equal(await selected.count(), 0)

  await selectWords(editor, "services", 0, 9)
  await page.getByRole("button", { name: "Quote in chat", exact: true }).click()
  await button("Pin quote 1").click()
  await local.fill("Do not copy this private question")
  await begin()
  await title.fill("Delivery date")
  await submit.click()
  await chat.getByText(/Could not start this conversation/).waitFor()
  assert.equal(await title.inputValue(), "Delivery date")
  assert.equal(await preview.textContent(), "five days")
  await submit.click()
  await selected.waitFor()
  assert(await focus(local))
  assert.equal(await local.inputValue(), "")
  assert.equal(await selected.textContent(), "five days")
  await button("Pin quote 1").waitFor()
  assert.equal(await sessions.locator("option").count(), 2)
  assert.deepEqual(posts, [{ action: "open" }, { action: "start", id: posts[1].id, name: "Delivery date" }, posts[1]])
  const created = (await openDocumentConversations(pool, scope)).filter(row => row.name === "Delivery date")
  assert.equal(created.length, 1)
  assert.deepEqual(created[0].messages, [])
  assert.deepEqual(unexpected, [])
  await local.fill("Show this quote")
  await button("Send message").click()
  await chat.locator("[data-quote-source]").waitFor()
  assert.equal(posts[3].conversation, created[0].id)
  assert.deepEqual(posts[3].quotes, [{ clause: "services", from: 12, to: 21 }])
  assert.equal(posts[3].revision, 2)
  assert.equal(posts[3].quoteHead, 2)
  // Search filters history, not the independent source for a new discussion.
  await button("Search this conversation").click()
  const search = chat.getByRole("searchbox")
  await search.fill("Show this quote")
  await begin()
  await button("Cancel").click()
  assert.equal(await search.inputValue(), "Show this quote")
  await search.press("Escape")
  await sessions.selectOption({ label: "Agreement conversation" })
  assert.equal(await local.inputValue(), "Do not copy this private question")
  await button("Unpin quote 1").waitFor()

  // A provider with question-only permission cannot inherit the selected passage.
  await button("Ask OpenAI").click()
  const model = chat.getByRole("textbox", { name: "Your request" })
  await model.fill("Private model question")
  await page.setViewportSize({ width: 834, height: 950 })
  const panel = page.getByRole("complementary", { name: "Reference inspector" })
  if (await chat.isVisible()) await panel.getByRole("button", { name: "Close inspector" }).click()
  await selectWords(editor, "payment", 6, 8)
  await start.tap()
  await title.waitFor()
  assert.equal(await preview.textContent(), "ten days")
  assert(await chat.evaluate(region => region.scrollWidth <= region.clientWidth))
  await title.fill("Payment date")
  if (process.env.CROSSCLAUSE_TEST_PANEL_CAPTURE) await panel.screenshot({ path: process.env.CROSSCLAUSE_TEST_PANEL_CAPTURE + "start-form.png" })
  await submit.tap()
  await local.waitFor()
  assert.equal(await selected.textContent(), "ten days")
  assert.equal(await local.inputValue(), "")
  await sessions.selectOption({ label: "Agreement conversation" })
  assert.equal(await model.inputValue(), "Private model question")
  assert.equal(await selected.count(), 0)
  assert.equal(posts.length, 5)
  assert.deepEqual(unexpected, [])
  // Once submitted, the empty session may already exist. A late receipt
  // must never switch the editor to it or attach wording to the old draft.
  await panel.getByRole("button", { name: "Close inspector" }).click()
  await begin()
  await title.fill("Delayed receipt")
  const admitted = Promise.withResolvers()
  const release = Promise.withResolvers()
  const delivered = Promise.withResolvers()
  await page.route(contract + "/chat", async route => {
    const response = await route.fetch()
    admitted.resolve()
    await release.promise
    await route.fulfill({ response }).catch(() => {})
    delivered.resolve()
  }, { times: 1 })
  try {
    await submit.click()
    await admitted.promise
    await panel.getByRole("button", { name: "Close inspector" }).click()
    await chat.waitFor({ state: "hidden" })
  } finally {
    release.resolve()
  }
  await delivered.promise
  await page.locator(".document-actions").getByRole("button", { name: "Chat", exact: true }).click()
  assert.equal(await model.inputValue(), "Private model question")
  assert.equal(await selected.count(), 0)
  assert.equal(await sessions.locator("option:checked").innerText(), "Agreement conversation")
  assert.deepEqual((await openDocumentConversations(pool, scope)).find(row => row.name === "Delayed receipt").messages, [])
  page.off("request", inspectAction)
  assert.deepEqual(unexpected, [])
  await page.setViewportSize({ width: 1440, height: 950 })
  await begin()
  await title.fill("Stale deadline")
  await editor.locator(".clause-body p").first().click()
  await page.keyboard.press("End")
  await page.keyboard.insertText(" Revised.")
  await chat.getByText(/The agreement has changed. Cancel/).waitFor()
  assert(await submit.isDisabled())
  await button("Cancel").click()
  assert.equal(await model.inputValue(), "Private model question")
  assert.equal(posts.length, 5)

  // Returning to a prepared editing task restores its own request and scope.
  await selectWords(editor, "services", 11, 9)
  await start.and(page.locator(":enabled")).waitFor()
  assert.equal((await readContract(pool, scope)).revision, 3)
  assert(await saveAiPolicy(pool, scope, 1, {
    enabled: true, provider: "openai", projectIds: [scope.projectId], purposes: ["chat", "drafting"],
    fields: ["question", "clause"], maxBytes: 8192, retentionDays: 30, monthlyPence: 500, runPence: 50,
  }))
  await page.reload()
  await page.locator(".document-actions").getByRole("button", { name: "Chat", exact: true }).click()
  await button("Tools").click()
  await chat.getByRole("menuitem", { name: "Agent edits", exact: true }).click()
  await model.fill("Improve the description of the services")
  await chat.getByRole("button", { name: /^Attach clause /i }).click()
  await begin()
  await title.fill("Clarify the timescale")
  await submit.click()
  await local.waitFor()
  assert.equal(await selected.textContent(), "five days")
  assert.equal(await local.inputValue(), "")
  await sessions.selectOption({ label: "Agreement conversation" })
  assert.equal(await model.inputValue(), "Improve the description of the services")
  await chat.locator(".chat-current-task").getByText("Agent edits").waitFor()
  await button("Remove attached clause").waitFor()
  assert.equal(await selected.count(), 0)
  assert.equal(posts.filter(post => post.action === "send").length, 1)
  const policy = await readAiPolicy(pool, scope)
  assert.equal(policy.spentPence, 0)
  assert.equal(policy.reservedPence, 0)
  assert.deepEqual(errors, [])
} finally {
  await Promise.all([browser.close(), pool.end()])
}
