// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { createContract, saveContract } from "../../../src/server/contracts.ts"
import { selectWords } from "../../browser/quote-selection.mjs"
import { listOrganisations } from "../../../src/server/organisations.ts"
import { listProjectAccess, revokeProjectAccess } from "../../../src/server/project-access.ts"
import { acceptProjectInvitation, issueProjectInvitation, registerProjectInvitee } from "../../../src/server/project-invitations.ts"
import { createProject, setProjectArchived } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { chooseLanguage } from "../../browser/account-menu.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
try {
  const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
  const [{ id: organisationId }] = await listOrganisations(pool, actorId)
  const create = async (project, title) => {
    const scope = { organisationId, actorId, projectId: randomUUID(), contractId: randomUUID() }
    assert(await createProject(pool, scope, scope.projectId, project))
    assert(await createContract(pool, scope, title))
    return scope
  }
  const current = await create("Printing", "Print order")
  const other = await create("Fulfilment", "Delivery schedule")
  const privateProject = await create("Restricted", "Unrelated draft")
  const email = "editor@example.test"
  const invite = scope => issueProjectInvitation(pool, randomUUID(), scope, { id: randomUUID(), email, role: "editor" })
  assert(await registerProjectInvitee(pool, (await invite(current)).token, { name: "Editor", email, password }))
  const { id } = (await listProjectAccess(pool, current)).find(member => member.email === email)
  assert(await acceptProjectInvitation(pool, (await invite(other)).token, id))
  const grant = (await listProjectAccess(pool, other)).find(member => member.id === id)
  const sibling = { ...current, contractId: randomUUID() }
  assert(await createContract(pool, sibling, "Proof approval"))
  const evidence = "clause-" + randomUUID()
  const save = async (target, text, base = 1, count = 1) => {
    const services = { type: "doc", attrs: { title: "Delivery" },
      content: [{ type: "paragraph", content: [{ type: "text", text }] }] }
    const order = Array.from({ length: count }, (_, i) => i ? "clause-" + randomUUID() : "services")
    const draft = { order, clauses: Object.fromEntries(order.map(key => [key, services])) }
    if (target === current) {
      draft.order.push(evidence)
      draft.clauses[evidence] = { type: "doc", attrs: { title: "Evidence" },
        content: [{ type: "paragraph", content: [{ type: "text", text: "Retain a signed receipt." }] }] }
    }
    assert.equal((await saveContract(pool, target, { base, requestId: randomUUID(), draft })).status, "saved")
  }
  await save(current, "Pay within five days.")
  await save(sibling, "Allow five business days for approval.")
  await save(other, "Delivery within five days.")
  await save(privateProject, "Private five days five days.", 1, 21)

  const page = await browser.newPage()
  await enrolFirstSession(page, { origin, email, password })
  const draft = scope => origin + "/workspace/" + organisationId + "/projects/" + scope.projectId + "/contracts/" + scope.contractId
  const endpoint = draft(current) + "/chat"
  const post = data => page.request.post(endpoint, { data, headers: { origin } })
  const sessions = async () => (await post({ action: "open" })).json()
  const before = await sessions()
  const request = { action: "wording", conversation: before[0].id, revision: 2, scope: "project", query: "five days" }
  const response = await post(request)
  assert.equal(response.status(), 200)
  assert.match(response.headers()["cache-control"], /private, no-store/)
  assert.deepEqual((await response.json()).items.map(item => item.title), ["Proof approval"])
  for (const extra of [{ query: null }, { query: "!" }, { query: "a".repeat(161) }, { scope: "all" },
    { projectId: privateProject.projectId }, { quotes: [] }, { provider: "model" }]) {
    assert.equal((await post({ ...request, ...extra })).status(), 400)
  }
  for (const changed of [{ conversation: randomUUID() }, { revision: 1 }]) {
    assert.equal((await post({ ...request, ...changed })).status(), 404)
  }

  await page.goto(draft(current) + "#chat")
  page.setDefaultTimeout(8000)
  const chat = page.getByRole("region", { name: "Chat", exact: true })
  const button = name => chat.getByRole("button", { name, exact: true })
  const composer = chat.getByRole("textbox", { name: "Ask about this agreement", exact: true })
  const panel = chat.getByRole("region", { name: "Wording in other agreements" })
  const field = panel.getByRole("searchbox")
  const submit = button("Search clauses")
  const sent = []
  page.on("request", r => {
    if (r.url() === endpoint && r.method() === "POST" && r.postDataJSON().action !== "open") sent.push(r.postDataJSON())
  })
  const question = "Where else did we agree this?"
  await composer.fill(question)
  await button("Project search").click()
  await field.waitFor()
  assert(await submit.isDisabled())
  await field.fill("  five days  ")
  const bytes = type => panel.locator('[data-bytes="' + type + '"]').textContent()
  assert.equal(parseInt(await bytes("request")), Buffer.byteLength(JSON.stringify(request)))
  assert.equal(parseInt(await bytes("external")), 0)
  assert.deepEqual(sent, [])
  await field.press("Enter")
  const proof = panel.getByRole("link", { name: /Proof approval/ })
  const delivery = panel.getByRole("link", { name: /Delivery schedule/ })
  await proof.waitFor()
  assert.deepEqual(sent, [request])
  assert.equal(await delivery.count(), 0)
  const withCurrent = button("Compare with this agreement")
  const picker = chat.getByRole("region", { name: "Compare with this agreement", exact: true })
  const filter = picker.getByRole("searchbox")
  const pay = picker.getByRole("link", { name: /1\. Delivery/ })
  assert.equal(await withCurrent.count(), 1)
  await withCurrent.press("Enter")
  await filter.waitFor()
  assert(await filter.evaluate(el => el === document.activeElement))
  assert.equal(await filter.inputValue(), "")
  assert.match(await picker.innerText(), /Proof approval/)
  assert.match(await picker.innerText(), /Printing · Print order/)
  await filter.fill("missing")
  await picker.getByText("No matching clauses.").waitFor()
  for (const term of ["§ 2", "evidence", "signed receipt"]) {
    await filter.fill(term)
    assert.equal(await pay.count(), 0)
    const receipt = picker.getByRole("link", { name: /2\. Evidence/ })
    const params = new URL(await receipt.getAttribute("href"), origin).searchParams
    assert.equal(params.get("left"), [current.projectId, current.contractId, 2, evidence].join("/"))
  }
  await page.keyboard.press("Escape")
  await field.waitFor()
  assert(await withCurrent.evaluate(el => el === document.activeElement))
  assert.equal(await field.inputValue(), "  five days  ")
  assert.deepEqual(sent, [request])
  await button("Organisation").click()
  assert.equal(await proof.count(), 0)
  await submit.click()
  await delivery.waitFor()
  assert.doesNotMatch(await panel.innerText(), /Private|Restricted|Print order/)
  assert.match(await panel.innerText(), /Allow five business days for approval/)
  if (process.env.CROSSCLAUSE_TEST_PANEL_CAPTURE) await chat.screenshot({
    path: process.env.CROSSCLAUSE_TEST_PANEL_CAPTURE + "wording.png",
  })
  const selection = panel.getByRole("checkbox")
  const compare = panel.getByRole("link", { name: /Compare selected clauses/ })
  await selection.first().check()
  assert.equal(await compare.count(), 0)
  await selection.last().check()
  await compare.waitFor()
  const selectedPair = await compare.getAttribute("href")
  const compareDelivery = panel.getByRole("listitem").filter({ hasText: "Delivery schedule" })
    .getByRole("button", { name: "Compare with this agreement" })
  await compareDelivery.click()
  await filter.fill("pay")
  await pay.waitFor()
  const currentComparison = new URL(await pay.getAttribute("href"), origin)
  assert.deepEqual([...currentComparison.searchParams], [
    ["left", [current.projectId, current.contractId, 2, "services"].join("/")],
    ["right", [other.projectId, other.contractId, 2, "services"].join("/")],
  ])
  if (process.env.CROSSCLAUSE_TEST_PANEL_CAPTURE) await chat.screenshot({
    path: process.env.CROSSCLAUSE_TEST_PANEL_CAPTURE + "compare-current.png",
  })
  await save(other, "Delivery within five days of payment.", 2)
  const opened = page.waitForEvent("popup")
  await pay.press("Enter")
  const sideBySide = await opened
  await sideBySide.getByRole("heading", { name: "Compare clauses", exact: true }).waitFor()
  assert.equal(sideBySide.url(), currentComparison.href)
  assert.deepEqual(await sideBySide.locator(".passage p").allTextContents(),
    ["Pay within five days.", "Delivery within five days."])
  await sideBySide.close()
  await button("Back to results").click()
  assert.equal(await compare.getAttribute("href"), selectedPair)
  assert(await compareDelivery.evaluate(el => el === document.activeElement))
  const pop = async link => {
    const opened = page.waitForEvent("popup")
    await link.click()
    const tab = await opened
    tab.setDefaultTimeout(7500)
    return tab
  }
  const comparison = await pop(compare)
  await comparison.getByRole("heading", { name: "Compare clauses", exact: true }).waitFor()
  assert.deepEqual((await comparison.locator(".passage p").allTextContents()).sort(),
    ["Allow five business days for approval.", "Delivery within five days."])
  const source = await pop(delivery)
  await source.waitForURL(draft(other) + "?revision=2&clause=services")
  await source.getByText("Delivery within five days.", { exact: true }).first().waitFor()
  await source.close()
  await comparison.close()
  await field.fill('"five days"')
  assert.equal(await compare.count(), 0)
  assert.equal(await selection.count(), 0)
  await submit.click()
  await delivery.waitFor()
  assert.equal(await proof.count(), 0)
  await page.route(endpoint, route => route.fulfill({ status: 503 }), { times: 1 })
  await submit.click()
  await panel.getByRole("alert").waitFor()
  assert.equal(await delivery.count(), 0)
  await submit.click()
  await delivery.waitFor()
  assert.equal(await setProjectArchived(pool, other, 1, true), "saved")
  const empty = panel.getByText("No matching clauses.", { exact: true })
  await submit.click()
  await empty.waitFor()
  assert.equal(await setProjectArchived(pool, other, 2, false), "saved")
  await submit.click()
  await delivery.waitFor()
  assert(await revokeProjectAccess(pool, other, id, grant.grantVersion))
  const denied = await page.request.get(currentComparison.href)
  assert.equal(denied.status(), 404)
  assert.doesNotMatch(await denied.text(), /Pay within five days|Delivery within five days/)
  await submit.click()
  await empty.waitFor()
  await page.keyboard.press("Escape")
  assert.equal(await composer.inputValue(), question)
  await composer.press("Control+Enter")
  await field.waitFor()
  assert.equal(await field.inputValue(), "")
  await button("Back to chat").click()
  await selectWords(page.getByTestId("canvas").locator(".tiptap"), "services", 11, 9)
  await button("Quote selection").click()
  await button("Pin quote 1").click()
  const tool = async () => {
    await button("Contract tools").click()
    await chat.getByRole("menuitem", { name: "Project search", exact: true }).click()
    await field.waitFor()
  }
  await tool()
  assert.equal(await field.inputValue(), "")
  await button("Use quote 1").click()
  assert.equal(await field.inputValue(), "five days")
  await submit.click()
  await withCurrent.click()
  await filter.fill("receipt")
  assert.equal(await pay.count(), 0)
  await button("Back to results").click()
  await button("Back to chat").click()
  await button("Omit quote 1 once").click()
  await tool()
  assert.equal(await button("Use quote 1").count(), 0)
  await button("Back to chat").click()
  await button("Include quote 1 now").waitFor()
  assert.equal(await composer.inputValue(), question)
  assert(sent.every(data => data.action === "wording" && !data.quotes && !data.text))
  assert.deepEqual(await sessions(), before)

  const held = Promise.withResolvers()
  const saving = Promise.withResolvers()
  await page.route(draft(current), async route => {
    if (route.request().method() === "POST") {
      saving.resolve()
      await held.promise
    }
    await route.continue()
  })
  await page.getByTestId("canvas").locator(".tiptap .clause-body p").first().click()
  await page.keyboard.insertText("Updated.")
  await saving.promise
  try {
    const count = sent.length
    await composer.press("Control+Enter")
    await Promise.race([field.waitFor(), chat.locator('[data-author="assistant"]').first().waitFor()])
    assert.equal(sent.length, count)
    await field.waitFor()
    assert(await button("Full search").isDisabled())
    await button("Back to chat").click()
    await button("Include quote 1 now").waitFor()
    assert.equal(await composer.inputValue(), question)
    assert.deepEqual(await sessions(), before)
    await tool()
    await field.fill("five days")
    await submit.click()
    await withCurrent.click()
    await picker.getByText("Unsaved edits are excluded.").waitFor()
    assert.doesNotMatch(await picker.innerText(), /Updated\./)
  } finally {
    const saved = page.waitForResponse(r => r.url() === draft(current) && r.request().method() === "POST")
    held.resolve()
    assert((await saved).ok())
  }
  await field.waitFor()
  assert.equal(await field.inputValue(), "")
  assert.equal(await picker.count(), 0)
  assert.equal(await proof.count(), 0)

  await page.goto(origin + "/workspace")
  await chooseLanguage(page, "ru")
  await page.getByRole("heading", { name: "Организации", exact: true, level: 1 }).waitFor()
  await page.goto(draft(current) + "#chat")
  const russian = page.getByRole("region", { name: "Чат", exact: true })
  const input = russian.getByRole("textbox", { name: "Задайте вопрос о договоре" })
  await input.fill("Где ещё мы так договорились?")
  await input.press("Control+Enter")
  await russian.getByRole("searchbox").fill("Delivery")
  await russian.getByRole("button", { name: "Найти пункты", exact: true }).click()
  await russian.getByRole("link", { name: /Proof approval/ }).waitFor()
  await russian.getByRole("button", { name: "Сравнить с этим договором", exact: true }).click()
  await russian.getByRole("searchbox").fill("пункт 2")
  await russian.getByRole("link", { name: /2\. Evidence/ }).waitFor()

  await save(sibling, "New deadline for proofs.", 2, 21)
  const latest = { ...request, revision: 3 }
  const limited = await (await post({ ...latest, query: "deadline" })).json()
  assert.equal(limited.more, true)
  assert.equal(limited.items.length, 20)
  assert.equal(new Set(limited.items.map(item => item.clause)).size, 20)
  assert.deepEqual((await (await post(latest)).json()).items, [])
} finally {
  await browser.close()
  await pool.end()
}
