// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { createContract, saveContract } from "../../../src/server/contracts.ts"
import { listProjectAccess, revokeProjectAccess } from "../../../src/server/project-access.ts"
import { acceptProjectInvitation, issueProjectInvitation } from "../../../src/server/project-invitations.ts"
import { createProject, setProjectArchived } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"
import { selectWords } from "../../browser/quote-selection.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
try {
  const owner = await browser.newPage()
  const editor = await browser.newPage()
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = owner.url()
  const project = async name => {
    const scope = { organisationId: new URL(workspace).pathname.split("/")[2],
      actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID, projectId: randomUUID(), contractId: randomUUID() }
    assert(await createProject(pool, scope, scope.projectId, name))
    return scope
  }
  const printing = await project("Printing")
  const packaging = await project("Packaging")
  const restricted = await project("Restricted")
  const path = workspace + "/projects/" + printing.projectId
  const colleague = { email: "editor@example.test", name: "Print Editor", role: "editor", password }
  await owner.goto(path + "/people")
  await registerColleague(owner, editor, colleague)
  await enrolFirstSession(editor, { origin, ...colleague })
  const { id } = (await listProjectAccess(pool, printing)).find(item => item.email === colleague.email)
  const invitation = await issueProjectInvitation(pool, randomUUID(), packaging, {
    id: randomUUID(), email: colleague.email, role: "editor",
  })
  assert(await acceptProjectInvitation(pool, invitation.token, id))
  const grant = (await listProjectAccess(pool, packaging)).find(item => item.id === id)
  const sibling = { ...printing, contractId: randomUUID() }
  assert(await createContract(pool, printing, "Print order"))
  assert(await createContract(pool, sibling, "Delivery schedule"))
  const change = async (base, text, target = sibling) => {
    const services = { type: "doc", attrs: { title: "Delivery" },
      content: [{ type: "paragraph", content: [{ type: "text", text }] }] }
    const draft = { order: ["services"], clauses: { services } }
    assert.equal((await saveContract(pool, target, { base, requestId: randomUUID(), draft })).status, "saved")
  }
  await change(1, "Print five copies.", printing)
  await change(1, "The original deadline is Tuesday.")
  for (const [scope, title] of [[packaging, "Pack"], [restricted, "Private"]]) {
    for (let i = 1; i <= 7; i++) assert(await createContract(pool, { ...scope, contractId: randomUUID() }, title + " " + i))
  }

  const contract = path + "/contracts/" + printing.contractId
  const endpoint = contract + "/chat"
  const post = data => editor.request.post(endpoint, { data, headers: { origin } })
  const sessions = async () => (await post({ action: "open" })).json()
  const before = await sessions()
  const request = { action: "activity", scope: "organisation", conversation: before[0].id, revision: 2 }
  const response = await post(request)
  assert.equal(response.status(), 200)
  assert.match(response.headers()["cache-control"], /private, no-store/)
  const result = await response.json()
  assert.deepEqual(Object.keys(result).sort(), ["items", "name", "scope"])
  assert.deepEqual(result.items.map(item => item.title), ["Pack 7", "Pack 6", "Pack 5", "Pack 4", "Pack 3", "Pack 2"])
  assert.doesNotMatch(JSON.stringify(result), /Restricted|Private|deadline|draft/)
  for (const extra of [{ text: "secret" }, { provider: "other" }, { projectId: restricted.projectId }, { scope: "all" }]) {
    assert.equal((await post({ ...request, ...extra })).status(), 400)
  }

  await editor.goto(contract + "#chat")
  const chat = editor.getByRole("region", { name: "Chat", exact: true })
  const composer = chat.getByRole("textbox", { name: "Ask about this agreement", exact: true })
  const answer = chat.getByRole("region", { name: "Recent activity" })
  const button = name => chat.getByRole("button", { name, exact: true })
  const question = "What changed in this project?"
  await composer.fill(question)
  await button("Project activity").waitFor()
  assert.match(await chat.locator('[data-bytes="message"]').textContent(), /^0\b/)
  const size = await chat.locator('[data-bytes="request"]').textContent()
  const sent = editor.waitForRequest(r => r.url() === endpoint && r.method() === "POST")
  await composer.press("Control+Enter")
  const requestSent = await sent
  assert.deepEqual(requestSent.postDataJSON(), { ...request, scope: "project" })
  assert.equal(parseInt(size), requestSent.postDataBuffer().length)
  const link = answer.getByRole("link", { name: /Delivery schedule/ })
  await link.waitFor()
  assert.equal(await answer.getByRole("link").count(), 2)
  assert.match(await answer.innerText(), /Printing/)
  await change(2, "The replacement deadline is Friday.")
  const popup = editor.waitForEvent("popup")
  await link.click()
  const page = await popup
  await page.waitForURL(path + "/contracts/" + sibling.contractId + "?revision=2")
  await page.getByText("The original deadline is Tuesday.", { exact: true }).first().waitFor()
  await page.close()
  await button("Organisation activity").click()
  const newest = answer.getByRole("link", { name: /Pack 7/ })
  await newest.waitFor()
  assert.equal(await answer.getByRole("link").count(), 6)
  assert.match(await answer.innerText(), /Browser Fixture Studio/)
  assert.match(await answer.innerText(), /Browser Owner/)
  assert.match(await answer.innerText(), /Created draft/)
  assert.ok(await answer.locator("time").first().getAttribute("datetime"))
  await editor.getByRole("separator", { name: "Resize reference inspector" }).press("Home")
  assert(await answer.evaluate(node => node.scrollWidth <= node.clientWidth))
  if (process.env.CROSSCLAUSE_TEST_PANEL_CAPTURE) await chat.screenshot({
    path: process.env.CROSSCLAUSE_TEST_PANEL_CAPTURE + "activity.png",
  })
  assert.equal(await setProjectArchived(pool, packaging, 1, true), "saved")
  await button("Refresh activity").click()
  await link.waitFor()
  assert.match(await link.getAttribute("href"), /revision=3$/)
  assert.doesNotMatch(await answer.innerText(), /Pack/)
  assert.equal(await setProjectArchived(pool, packaging, 2, false), "saved")
  await button("Refresh activity").click()
  await newest.waitFor()
  assert(await revokeProjectAccess(pool, packaging, id, grant.grantVersion))
  await button("Refresh activity").click()
  await link.waitFor()
  assert.doesNotMatch(await answer.innerText(), /Pack/)
  await editor.route(endpoint, route => route.fulfill({ status: 503 }), { times: 1 })
  await button("Refresh activity").click()
  await answer.getByRole("alert").waitFor()
  assert.equal(await answer.getByRole("link").count(), 0)
  await button("Refresh activity").click()
  await link.waitFor()
  await editor.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })))
  assert.equal(await chat.getByText("Delivery schedule", { exact: true }).count(), 0)
  await editor.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })))
  await composer.waitFor()
  assert.equal(await composer.inputValue(), question)
  await composer.fill("Что изменилось в организации?")
  await button("Send message").click()
  await link.waitFor()
  assert.equal(await button("Organisation activity").getAttribute("aria-pressed"), "true")
  await button("Back to chat").click()
  await chat.getByRole("button", { name: /^Attach clause 1\b/i }).click()
  await button("Pin in this chat").click()
  await composer.fill("Keep this draft private.")
  await button("Contract tools").click()
  await chat.getByRole("menuitem", { name: "Project activity", exact: true }).click()
  await link.waitFor()
  await editor.keyboard.press("Escape")
  await composer.waitFor()
  assert.equal(await composer.inputValue(), "Keep this draft private.")
  await button("Unpin clause").waitFor()
  assert.deepEqual(await sessions(), before)
  const lookupWithOmission = async include => {
    await composer.fill(question)
    const read = editor.waitForRequest(r => r.url() === endpoint && r.method() === "POST")
    await button("Send message").click()
    assert.deepEqual((await read).postDataJSON(), { ...request, scope: "project" })
    await link.waitFor()
    await button("Back to chat").click()
    assert.equal(await composer.inputValue(), question)
    await button(include).waitFor()
    assert.deepEqual(await sessions(), before)
  }
  await button("Omit once").click()
  await lookupWithOmission("Include now")
  await button("Remove attached clause").click()
  await selectWords(editor.getByTestId("canvas").locator(".tiptap"), "services", 0, 5)
  await button("Quote selection").click()
  await button("Pin quote 1").click()
  await button("Omit quote 1 once").click()
  await lookupWithOmission("Include quote 1 now")
  await button("Include quote 1 now").click()
  // A normal send with a pin remains a question about that clause.
  await composer.fill(question)
  const pinned = editor.waitForRequest(r => r.url() === endpoint && r.method() === "POST")
  await button("Send message").click()
  const payload = (await pinned).postDataJSON()
  assert.equal(payload.action, "send")
  assert.deepEqual(payload.quotes, [{ clause: "services", from: 1, to: 6 }])
  await chat.locator('[data-author="assistant"]').first().waitFor()
} finally {
  await browser.close()
  await pool.end()
}
