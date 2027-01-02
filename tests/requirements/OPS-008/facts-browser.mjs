// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { createOrganisationClient, linkProjectClient, listProjectClientLinks, unlinkProjectClient } from "../../../src/server/clients.ts"
import { manageMemory } from "../../../src/server/party-memory.ts"
import { createContract } from "../../../src/server/contracts.ts"
import { listOrganisations } from "../../../src/server/organisations.ts"
import { listProjectAccess, revokeProjectAccess } from "../../../src/server/project-access.ts"
import { acceptProjectInvitation, issueProjectInvitation, registerProjectInvitee } from "../../../src/server/project-invitations.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { chooseLanguage } from "../../browser/account-menu.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
try {
  const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
  const [{ id: organisationId }] = await listOrganisations(pool, actorId)
  const owner = { actorId, organisationId, projectId: randomUUID(), contractId: randomUUID() }
  const other = { ...owner, projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, owner, owner.projectId, "Print jobs"))
  assert(await createProject(pool, other, other.projectId, "Other project"))
  assert(await createContract(pool, owner, "Printing agreement"))
  assert(await createContract(pool, other, "Restricted agreement"))
  const email = "editor@example.test"
  const invite = scope => issueProjectInvitation(pool, randomUUID(), scope, { id: randomUUID(), email, role: "editor" })
  assert(await registerProjectInvitee(pool, (await invite(owner)).token, { name: "Editor", email, password }))
  const editor = (await listProjectAccess(pool, owner)).find(person => person.email === email)
  assert(await acceptProjectInvitation(pool, (await invite(other)).token, editor.id))
  const page = await browser.newPage()
  await enrolFirstSession(page, { origin, email, password })
  const href = origin + "/workspace/" + organisationId + "/projects/" + owner.projectId + "/contracts/" + owner.contractId
  const endpoint = href + "/chat"
  const post = data => page.request.post(endpoint, { data, headers: { origin } })
  const sessions = async () => (await post({ action: "open" })).json()
  const before = await sessions()
  const list = { action: "facts", conversation: before[0].id, revision: 1 }
  const empty = await post(list)
  assert.equal(empty.status(), 200)
  assert.match(empty.headers()["cache-control"], /private, no-store/)
  assert.deepEqual((await empty.json()).facts, [])
  const author = { ...owner, actorId: editor.id }
  const client = randomUUID()
  const namesake = client.slice(0, 9) + (client[9] === "a" ? "b" : "a") + client.slice(10)
  const outside = randomUUID()
  for (const id of [client, namesake, outside]) {
    assert(await createOrganisationClient(pool, owner, id, "Northbank"))
    assert(await linkProjectClient(pool, id === outside ? other : owner, id))
  }
  async function remember(scope, clientId, text, kind, ref) {
    const fact = { clientId, text, kind, source: "Never display these minutes" }
    const data = await manageMemory(pool, scope, { action: "remember", fact, ...(ref && { ref }) })
    assert.equal(data.status, "memory")
    const { id, version } = data.facts.find(item => item.text === text)
    return { id, version }
  }
  const colleague = await remember(owner, null, "Private owner terms", "confirmed")
  const foreign = await remember({ ...other, actorId: editor.id }, outside, "Outside project", "unknown")
  const company = await remember(author, null, "Allow five days for printing.", "confirmed")
  const delivery = await remember(author, client, "Delivery in three days.", "hypothetical")
  const second = await remember(author, namesake, "Courier available on Friday.", "unknown")
  const result = await (await post(list)).json()
  assert.equal(result.facts.length, 3)
  assert.deepEqual(Object.keys(result.facts[0]).sort(), ["client", "id", "kind", "text", "updated", "version"])
  assert(!JSON.stringify(result).includes("minutes"))
  const detail = { ...list, ...delivery }
  assert.deepEqual((await (await post(detail)).json()).fact, result.facts.find(item => item.id === delivery.id))
  for (const extra of [{ ...delivery, version: 99 }, colleague, foreign, { conversation: randomUUID() }, { revision: 2 }]) {
    const denied = await post({ ...list, ...extra })
    assert.equal(denied.status(), 404)
    assert.equal(await denied.text(), "")
  }
  for (const extra of [{ id: client }, { version: 1 }, { ...company, version: 0 }, { ...delivery, version: 1.5 },
    { ...second, id: "bad" }, { text: "question" }, { query: "printing" }, { clientId: client }, { provider: "openai" }]) {
    assert.equal((await post({ ...list, ...extra })).status(), 400)
  }

  const sent = []
  const external = []
  page.on("request", request => {
    if (request.url() === endpoint && request.method() === "POST" && request.postDataJSON().action !== "open") {
      sent.push(request.postDataJSON())
    }
    if (new URL(request.url()).origin !== origin) external.push(request.url())
  })
  page.setDefaultTimeout(9000)
  await page.goto(href + "#chat")
  const chat = page.getByRole("region", { name: "Chat", exact: true })
  const button = name => chat.getByRole("button", { name, exact: true })
  const question = chat.getByRole("textbox", { name: "Ask about this agreement" })
  const picker = page.getByRole("dialog", { name: "Add reference" })
  const facts = picker.getByRole("button", { name: "My facts", exact: true })
  const search = picker.getByRole("searchbox")
  const prompt = "What can we promise?"
  await chat.getByRole("button", { name: /^Attach clause 1\b/i }).click()
  await button("Pin in this chat").click()
  await button("Omit once").click()
  await question.fill(prompt)
  await question.evaluate(el => el.setSelectionRange(5, 5))
  await question.press("@")
  await search.fill("fees")
  await facts.click()
  const first = picker.getByRole("button", { name: /Delivery in three/ })
  await first.waitFor()
  assert.match(await first.innerText(), new RegExp(client.slice(0, 10)))
  assert.match(await picker.getByRole("button", { name: /Courier/ }).innerText(), new RegExp(namesake.slice(0, 10)))
  const capture = process.env.CROSSCLAUSE_TEST_PANEL_CAPTURE
  if (capture) await picker.screenshot({ path: capture + "facts.png" })
  await search.fill("Hypothetical")
  assert.equal(await picker.getByRole("button", { name: /Courier/ }).count(), 0)
  await search.press("ArrowDown")
  assert(await first.evaluate(el => el === document.activeElement))
  await first.press("Enter")
  await picker.getByText("Delivery in three days.", { exact: true }).waitFor()
  await picker.getByText(/v1 ·/).waitFor()
  assert.deepEqual(sent, [list, detail])
  await picker.getByRole("button", { name: "Back to facts" }).click()
  await first.waitFor()
  assert.equal(await search.inputValue(), "Hypothetical")
  await picker.getByRole("button", { name: "Back to clauses" }).click()
  assert.equal(await search.inputValue(), "fees")
  await page.keyboard.press("Escape")
  await picker.waitFor({ state: "hidden" })
  assert.equal(await question.inputValue(), prompt)
  assert.equal(await question.evaluate(el => el.selectionStart), 5)
  await button("Include now").waitFor()

  const previousRequests = [list, detail, list] // Back to facts reloads the list.
  const request = "Покажи мои факты"
  await question.fill(request)
  await button("My facts").waitFor()
  await button("Dismiss suggestions").click()
  assert.equal(await button("My facts").count(), 0)
  await question.fill(request + "?")
  await question.evaluate(el => el.setSelectionRange(7, 7))
  assert.deepEqual(sent, previousRequests)
  await button("My facts").click()
  await first.waitFor()
  assert.deepEqual(sent, [...previousRequests, list])
  assert(await search.evaluate(el => el === document.activeElement))
  await page.keyboard.press("Escape")
  await picker.waitFor({ state: "hidden" })
  assert.equal(await question.inputValue(), request + "?")
  assert.equal(await question.evaluate(el => el.selectionStart), 7)
  assert(await question.evaluate(el => el === document.activeElement))
  await button("Include now").waitFor()

  await button("Add reference").click()
  await facts.click()
  await first.waitFor()
  await remember(author, client, "Delivery in four days.", "confirmed", delivery)
  await first.click()
  await picker.getByRole("alert").waitFor()
  assert.doesNotMatch(await picker.innerText(), /three days|four days/)
  await picker.getByRole("button", { name: "Reload facts" }).click()
  const current = picker.getByRole("button", { name: /Delivery in four/ })
  await current.waitFor()
  const link = (await listProjectClientLinks(pool, owner)).find(entry => entry.id === client)
  assert(await unlinkProjectClient(pool, owner, client, randomUUID(), link.associationId))
  await current.click()
  await picker.getByRole("alert").waitFor()
  assert.doesNotMatch(await picker.innerText(), /four days/)
  await picker.getByRole("button", { name: "Reload facts" }).click()
  await picker.getByRole("button", { name: /Courier/ }).waitFor()
  assert.equal(await current.count(), 0)
  await page.keyboard.press("Escape")
  assert.deepEqual(await sessions(), before)
  assert.deepEqual(external, [])

  await page.goto(origin + "/workspace")
  await chooseLanguage(page, "ru")
  await page.getByRole("heading", { name: "Организации", exact: true, level: 1 }).waitFor()
  await page.goto(href + "#chat")
  await page.getByRole("separator", { name: "Изменить ширину панели ссылок" }).press("Home")
  await page.getByRole("button", { name: "Добавить источник", exact: true }).click()
  const ru = page.getByRole("dialog", { name: "Добавить источник" })
  await ru.getByRole("button", { name: "Мои факты" }).click()
  await ru.getByRole("button", { name: /Allow five days/ }).click()
  await ru.getByText(/Подтверждено/).waitFor()
  if (capture) await ru.screenshot({ path: capture + "fact-ru.png" })
  assert(await ru.evaluate(el => el.scrollWidth <= el.clientWidth))
  assert(await revokeProjectAccess(pool, owner, editor.id, editor.grantVersion))
  for (const input of [list, { ...list, ...second }]) assert.equal((await post(input)).status(), 404)
} finally {
  await browser.close()
  await pool.end()
}
