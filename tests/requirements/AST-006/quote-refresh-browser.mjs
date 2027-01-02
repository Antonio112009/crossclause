// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { chromium } from "playwright"
import { Pool } from "pg"
import { readAiPolicy, saveAiPolicy } from "../../../src/server/ai-policy.ts"
import { createContract, saveContract } from "../../../src/server/contracts.ts"
import { modelCatalogue } from "../../../src/server/model-catalogue.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { selectWords } from "../../browser/quote-selection.mjs"

const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 950 } })
  const errors = []
  page.on("pageerror", error => errors.push(error.message))
  await enrolFirstSession(page, { origin: process.env.CROSSCLAUSE_URL, email: "owner@example.test", password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD })
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const scope = { organisationId: page.url().split("/").at(-1), actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID,
    projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Delivery"))
  assert(await createContract(pool, scope, "Printing agreement"))
  const paragraph = text => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] })
  const clauses = { services: paragraph("five days, five days. Private."), payment: paragraph("Allow ten days for payment.") }
  assert.equal((await saveContract(pool, scope, {
    base: 1, requestId: randomUUID(), draft: { order: ["services", "payment"], clauses },
  })).status, "saved")
  const [preset, , alternative] = modelCatalogue()
  assert(await saveAiPolicy(pool, scope, 0, {
    enabled: true, provider: "openai", projectIds: [scope.projectId], purposes: ["chat"],
    routes: { defaultModel: preset.id, overrides: {}, choices: [alternative.id] },
    fields: ["question", "clause", "history"], maxBytes: 8192, retentionDays: 30, monthlyPence: 500, runPence: 50,
  }))
  const contract = page.url() + "/projects/" + scope.projectId + "/contracts/" + scope.contractId
  const sends = []
  page.on("request", request => {
    if (request.url() === contract + "/chat" && request.postDataJSON().action === "send") sends.push(request.postDataJSON())
  })
  await page.goto(contract)
  await page.locator(".document-actions").getByRole("button", { name: "Chat", exact: true }).click()
  const chat = page.getByRole("region", { name: "Chat", exact: true })
  const button = name => chat.getByRole("button", { name, exact: true })
  const editor = page.getByTestId("canvas").locator(".tiptap")
  const select = (id, from, size) => selectWords(editor, id, from, size)
  const local = chat.getByRole("textbox", { name: "Ask about this agreement" })
  const model = chat.getByRole("textbox", { name: "Your request" })
  const attached = chat.getByRole("group", { name: "Quoted wording" })
  const panel = page.getByRole("complementary", { name: "Reference inspector" })
  const capture = async name => {
    if (process.env.CROSSCLAUSE_TEST_PANEL_CAPTURE) await panel.screenshot({ path: process.env.CROSSCLAUSE_TEST_PANEL_CAPTURE + name + ".png" })
  }
  const send = button("Send message")
  const preview = button("Preview request")
  const approve = button("Send to OpenAI")
  const refresh = revision => button("Update all quotes to revision " + revision)
  const keep = revision => button("Use revision " + revision + " for this question")
  const add = async offset => {
    await select("services", offset, 9)
    await button("Quote selection").click()
    await button("Pin quote 1").click()
    await select("payment", 6, 8)
    await button("Quote selection").click()
    await button("Pin quote 2").click()
    await button("Omit quote 2 once").click()
  }
  await local.fill("Show this quote")
  await add(11)
  await local.fill("Открой правила компании")
  await button("Company rules").click()
  const picker = page.getByRole("dialog", { name: "Add reference" })
  await picker.getByText("There are no active company rules.").waitFor()
  await page.keyboard.press("Escape")
  await picker.waitFor({ state: "hidden" })
  await button("Unpin quote 1").waitFor()
  await button("Include quote 1 now").waitFor()
  assert.equal(await attached.locator("[data-omitted] blockquote").textContent(), "ten days")
  assert.deepEqual(sends, [])
  await local.fill("Show this quote")
  await button("Ask a model").click()
  await model.fill("Check the deadline")
  await add(0)
  await preview.click()
  await approve.waitFor()

  // Moving a clause does not change its words. Require one explicit choice
  // for the complete set, even though the payment pin is omitted this turn.
  const outline = page.getByRole("navigation", { name: "Document outline", exact: true })
  await outline.getByRole("button", { name: /Fees and payment$/ }).click()
  await outline.getByRole("button", { name: "Move selected clause up" }).click()
  await keep(2).waitFor()
  assert.equal(await approve.count(), 0)
  assert(await preview.isDisabled())
  assert.equal(await refresh(3).count(), 1)
  await button("Revision 3 · § 1").waitFor()
  await button("Revision 3 · § 2").waitFor()
  await capture("renumber")
  await refresh(3).press("Enter")
  assert.equal(await model.inputValue(), "Check the deadline")
  await button("Quote 1 · § 2").waitFor()
  await button("Include quote 1 now").waitFor()
  assert.equal(await approve.count(), 0)
  await preview.click()
  await approve.waitFor()
  const payload = chat.locator(".chat-model details")
  await payload.locator("summary").click()
  assert.deepEqual(JSON.parse(await payload.locator("p").last().textContent()), {
    question: "Check the deadline", quotes: [{ clause: "2", text: "five days" }],
  })
  await button("Local assistant").click()
  await refresh(3).click()
  assert.equal(await local.inputValue(), "Show this quote")
  assert.deepEqual(sends, [])
  await send.click()
  await button("Omit quote 2 once").waitFor()
  assert.equal(sends.length, 1)
  assert.equal(sends[0].revision, 3)
  assert.equal(sends[0].quoteHead, 3)
  assert.deepEqual(sends[0].quotes, [{ clause: "services", from: 12, to: 21 }])
  assert.doesNotMatch(JSON.stringify(sends), /five days|ten days|Private/)

  // The second occurrence now occupies the first one's exact old positions.
  // A matching string, even at matching offsets, is not enough.
  await button("Ask a model").click()
  await model.waitFor()
  await select("services", 0, 11)
  await editor.evaluate(root => root.editor.commands.deleteSelection())
  await refresh(4).waitFor()
  assert(await refresh(4).isDisabled())
  const use = button("Use selection")
  const undo = button("Undo replacement")
  assert.equal(await use.count(), 1)
  assert(await use.isDisabled())
  await select("payment", 6, 8)
  await attached.getByText("This passage is already attached.").waitFor()
  assert(await use.isDisabled())
  await select("services", 0, 9)
  await use.click()
  await undo.waitFor()
  assert(await refresh(4).isEnabled())
  assert(await preview.isDisabled())
  await undo.click()
  assert(await refresh(4).isDisabled())
  await use.click()
  const settings = chat.locator(".chat-model-question > button[aria-expanded]")
  await settings.click()
  const route = chat.locator('select[name="route"]')
  await route.selectOption(alternative.id)
  await chat.getByRole("alert").filter({ hasText: /another provider/ }).waitFor()
  assert.equal(await refresh(4).count(), 0)
  assert.equal(await undo.count(), 0)
  assert(await preview.isDisabled())
  await route.selectOption("")
  await settings.click()
  assert(await refresh(4).isDisabled())
  await select("services", 0, 9)
  await use.click()
  await button("Local assistant").click()
  await refresh(4).waitFor()
  assert.equal(await undo.count(), 0)
  await button("Ask a model").click()
  await refresh(4).waitFor()
  assert(await refresh(4).isDisabled())
  await select("services", 0, 9)
  await use.click()
  await undo.waitFor()

  // A further save invalidates the staged change, including an omitted pin.
  await select("payment", 6, 8)
  await editor.evaluate(root => root.editor.commands.insertContent("six days"))
  await refresh(5).waitFor()
  assert.equal(await undo.count(), 0)
  assert.equal(await use.count(), 2)
  assert(await refresh(5).isDisabled())
  await select("services", 0, 9)
  await use.first().click()
  assert(await refresh(5).isDisabled())
  await select("payment", 6, 8)
  await use.click()
  const replacement = attached.getByText("six days", { exact: true })
  await replacement.waitFor()
  assert(await undo.last().evaluate(element => document.activeElement === element))
  assert.deepEqual(await attached.locator("blockquote").allTextContents(), ["five days", "ten days"])
  assert.equal(await model.inputValue(), "Check the deadline")
  assert(await preview.isDisabled())
  assert.equal(await approve.count(), 0)
  assert.equal(sends.length, 1)
  await page.getByRole("separator", { name: "Resize reference inspector" }).press("Home")
  assert(await attached.evaluate(element => element.scrollWidth <= element.clientWidth))
  assert(await replacement.evaluate(element => {
    const list = element.closest(".chat-quote-set").getBoundingClientRect()
    const text = element.getBoundingClientRect()
    return text.top >= list.top && text.bottom <= list.bottom
  }))
  await capture("replacement")
  await refresh(5).click()
  assert.deepEqual(await attached.locator("blockquote").allTextContents(), ["five days", "six days"])
  await button("Unpin quote 1").waitFor()
  await button("Include quote 1 now").click()
  await button("Unpin quote 2").waitFor()
  await preview.click()
  await approve.waitFor()
  await payload.locator("summary").click()
  assert.deepEqual(JSON.parse(await payload.locator("p").last().textContent()), {
    question: "Check the deadline", quotes: [{ clause: "2", text: "five days" }, { clause: "1", text: "six days" }],
  })
  assert.equal((await readAiPolicy(pool, scope)).spentPence, 0)
  await approve.click()
  await chat.getByText("Refreshed passages received.").waitFor()
  await button("Quote 1 · § 2 · Revision 5").waitFor()
  await button("Quote 2 · § 1 · Revision 5").waitFor()
  await attached.getByText("2 quotes included · Revision 5").waitFor()
  assert.deepEqual(errors, [])
} finally {
  await Promise.all([browser.close(), pool.end()])
}
