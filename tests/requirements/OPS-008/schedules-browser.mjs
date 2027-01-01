// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { linkSnapshotSchedule, unlinkSnapshotSchedule } from "../../../src/server/snapshot-schedules.ts"
import { createContract, saveContract } from "../../../src/server/contracts.ts"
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
  const other = { ...owner, projectId: randomUUID() }
  assert(await createProject(pool, owner, owner.projectId, "Print jobs"))
  assert(await createProject(pool, other, other.projectId, "Other project"))
  assert(await createContract(pool, owner, "Printing agreement"))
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
  const list = { action: "schedules", conversation: before[0].id, revision: 1, agreementRevision: 1 }
  const response = await post(list)
  assert.equal(response.status(), 200)
  assert.match(response.headers()["cache-control"], /private, no-store/)
  assert.deepEqual((await response.json()).schedules, [])

  const schedule = { ...owner, contractId: randomUUID() }
  const elsewhere = { ...owner, contractId: randomUUID() }
  assert(await createContract(pool, schedule, "Volume price list"))
  assert(await createContract(pool, elsewhere, "Private unrelated terms"))
  async function save(scope, base, text) {
    const payment = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] }
    const draft = { order: ["payment"], clauses: { payment } }
    assert.equal((await saveContract(pool, scope, { base, requestId: randomUUID(), draft })).revision, base + 1)
  }
  async function name(scope, revision, label) {
    const snapshot = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision, name: label })
    assert(snapshot)
    return { ...scope, snapshotId: snapshot.id }
  }
  const key = scope => scope.contractId + ":" + scope.snapshotId
  const agreed = "Apply the volume discount for print runs over 500."
  const discount = "A print run over 500 qualifies for a 10% discount."
  const updated = "A print run over 500 qualifies for a 5% discount."
  await save(owner, 1, agreed)
  const offer = await name(owner, 2, "Quotation")
  const final = await name(owner, 2, "Approved terms")
  await save(schedule, 1, discount)
  const prices = await name(schedule, 2, "January prices")
  const indirect = await name(elsewhere, 1, "Indirect")
  const link = randomUUID()
  const alias = randomUUID()
  assert(await linkSnapshotSchedule(pool, offer, link, key(prices)))
  assert(await linkSnapshotSchedule(pool, final, alias, key(prices)))
  assert(await linkSnapshotSchedule(pool, prices, randomUUID(), key(indirect)))
  await save(schedule, 2, updated)
  const later = await name(schedule, 3, "New prices")
  await save(owner, 2, "The fee is fixed.")
  assert.equal((await post(list)).status(), 404)
  list.revision = list.agreementRevision = 3
  assert.deepEqual((await (await post(list)).json()).schedules, [])
  list.agreementRevision = 2
  const detail = { ...list, target: key(prices) }
  const directory = await (await post(list)).json()
  assert.equal(directory.schedules.length, 1)
  const [item] = directory.schedules
  assert.deepEqual(item, { target: key(prices), title: "Volume price list", snapshot: "January prices",
    revision: 2, head: 3, agreements: ["Approved terms", "Quotation"] })
  assert.doesNotMatch(JSON.stringify(directory), /5%|10%|Private|Indirect|payment|print runs|New prices/)
  const content = await (await post(detail)).json()
  assert.equal(content.clauses[0].text, discount)
  assert.doesNotMatch(JSON.stringify(content), /5%|Private|Indirect|New prices|draft|brief|letterhead/i)
  for (const extra of [{ agreementRevision: 0 }, { agreementRevision: 4 }, { agreementRevision: 2.2 }, { revision: 2147483648 },
    { target: null }, { target: prices.contractId }, { target: key(prices) + ":junk" }, { query: "prices" },
    { clause: "payment" }, { projectId: other.projectId }, { provider: "external" }]) {
    assert.equal((await post({ ...list, ...extra })).status(), 400)
  }
  for (const extra of [{ target: key(indirect) }, { target: key(later) }, { agreementRevision: 3 }, { conversation: randomUUID() }]) {
    assert.equal((await post({ ...detail, ...extra })).status(), 404)
  }

  await page.goto(href + "#chat")
  page.setDefaultTimeout(9000)
  const sent = []
  const external = []
  page.on("request", request => {
    if (request.url() === endpoint && request.method() === "POST" && request.postDataJSON().action !== "open") {
      sent.push(request.postDataJSON())
    }
    if (new URL(request.url()).origin !== origin) external.push(request.url())
  })
  const chat = page.getByRole("region", { name: "Chat", exact: true })
  const question = chat.getByRole("textbox", { name: "Ask about this agreement" })
  const picker = page.getByRole("dialog", { name: "Add reference" })
  const button = name => picker.getByRole("button", { name, exact: true })
  const plus = chat.getByRole("button", { name: "Add reference" })
  const schedules = button("Schedules")
  const search = picker.getByRole("searchbox")
  const first = picker.getByRole("button", { name: /January prices/ })
  const revision = picker.getByRole("combobox", { name: "Saved revision" })
  const prompt = "Check my print price"
  await question.fill(prompt)
  await question.evaluate(el => el.setSelectionRange(6, 6))
  await question.press("@")
  await schedules.click()
  const empty = picker.getByText("No schedules are linked to this revision.")
  await empty.waitFor()
  await button("Back to clauses").click()
  await revision.selectOption("2")
  await search.fill("volume")
  await picker.getByRole("button").filter({ hasText: agreed }).waitFor()
  await schedules.click()
  await first.waitFor()
  assert.equal(await first.count(), 1)
  assert.match(await picker.innerText(), /Working revision 3/)
  assert.match(await picker.innerText(), /Approved terms/)
  assert.match(await picker.innerText(), /Quotation/)
  await search.fill("missing")
  await picker.getByText("No matching schedules.").waitFor()
  await search.fill("january")
  assert.deepEqual(sent, [{ ...list, agreementRevision: 3 }, list])
  assert(await unlinkSnapshotSchedule(pool, offer, link))
  await search.press("ArrowDown")
  assert(await first.evaluate(el => document.activeElement === el))
  await first.press("Enter")
  const row = picker.getByRole("button").filter({ hasText: discount })
  await row.waitFor()
  assert.deepEqual(sent.at(-1), detail)
  assert.match(await picker.innerText(), /Approved terms/)
  assert.doesNotMatch(await picker.innerText(), /5%|Quotation/)
  const path = new URL(href).pathname.replace(owner.contractId, schedule.contractId)
  assert.equal(await picker.getByRole("link", { name: /Open schedule/ }).getAttribute("href"), path + "?revision=2")
  await search.fill("10%")
  await search.press("Enter")
  const source = picker.getByRole("link", { name: "Open saved wording" })
  assert.equal(await source.getAttribute("href"), path + "?revision=2&clause=payment")
  assert.equal(await button("Attach whole clause").count(), 0)
  assert.match(await picker.innerText(), /10% discount/)
  if (process.env.CROSSCLAUSE_TEST_PANEL_CAPTURE) await picker.screenshot({
    path: process.env.CROSSCLAUSE_TEST_PANEL_CAPTURE + "schedule.png",
  })
  await button("Compare with this agreement").click()
  await search.fill("volume")
  const pair = picker.getByRole("link", { name: /1\./ })
  await pair.waitFor()
  assert((await picker.innerText()).includes(discount), "The short excerpt should retain the qualifying print volume")
  assert(await picker.evaluate(el => el.scrollWidth <= el.clientWidth))
  if (process.env.CROSSCLAUSE_TEST_PANEL_CAPTURE) await picker.screenshot({
    path: process.env.CROSSCLAUSE_TEST_PANEL_CAPTURE + "schedule-comparison.png",
  })
  const url = new URL(await pair.getAttribute("href"), origin)
  assert.equal(url.searchParams.get("left"), [owner.projectId, owner.contractId, 2, "payment"].join("/"))
  assert.equal(url.searchParams.get("right"), [owner.projectId, schedule.contractId, 2, "payment"].join("/"))
  assert.equal(url.searchParams.size, 2)
  const opened = page.waitForEvent("popup")
  await pair.press("Enter")
  const comparison = await opened
  await comparison.getByRole("heading", { name: "Compare clauses", exact: true }).waitFor()
  assert.deepEqual(await comparison.locator(".passage p").allTextContents(), [agreed, discount])
  await comparison.close()
  await button("Back").click()
  await source.waitFor()
  await button("Back").click()
  assert.equal(await search.inputValue(), "10%")
  await button("Back to schedules").click()
  await first.waitFor()
  assert.equal(await search.inputValue(), "january")
  await button("Back to clauses").click()
  assert.equal(await search.inputValue(), "volume")
  assert.equal(await revision.inputValue(), "2")
  await page.keyboard.press("Escape")
  await picker.waitFor({ state: "hidden" })
  assert.equal(await question.evaluate(el => el.selectionStart), 6)
  assert.equal(await question.inputValue(), prompt)

  await plus.click()
  await revision.selectOption("2")
  await search.fill("volume")
  await picker.getByRole("button").filter({ hasText: agreed }).click()
  await button("Attach whole clause").click()
  await chat.getByRole("button", { name: "Pin in this chat", exact: true }).click()
  await chat.getByRole("button", { name: "Omit once", exact: true }).click()
  await plus.click()
  await schedules.click()
  await first.waitFor()
  assert(await unlinkSnapshotSchedule(pool, final, alias))
  await first.click()
  await picker.getByRole("alert").waitFor()
  assert.doesNotMatch(await picker.innerText(), /discount|10%/)
  await button("Reload schedules").click()
  await empty.waitFor()
  await page.keyboard.press("Escape")
  await chat.getByRole("button", { name: "Include now", exact: true }).waitFor()
  assert.equal(await question.inputValue(), prompt)
  assert.deepEqual(await sessions(), before)
  assert(sent.every(request => request.action === "schedules" && !request.query && !request.text))
  assert.deepEqual(external, [])

  assert(await linkSnapshotSchedule(pool, final, randomUUID(), key(prices)))
  assert(await linkSnapshotSchedule(pool, final, randomUUID(), key(later)))
  assert.equal((await (await post(list)).json()).schedules.length, 2)
  await page.goto(origin + "/workspace")
  await chooseLanguage(page, "ru")
  await page.getByRole("heading", { name: "Организации", level: 1, exact: true }).waitFor()
  await page.goto(href + "#chat")
  await page.getByRole("button", { name: "Добавить источник", exact: true }).click()
  const ru = page.getByRole("dialog", { name: "Добавить источник" })
  await ru.getByRole("combobox").selectOption("2")
  await ru.getByRole("button", { name: "Приложения", exact: true }).click()
  const choice = ru.getByRole("button", { name: /January prices/ })
  await choice.waitFor()
  await ru.getByRole("button", { name: /New prices/ }).waitFor()
  assert(await ru.evaluate(el => el.scrollWidth <= el.clientWidth))
  // Revoke during the lookup. The live access stream can retire the
  // entire workspace before the lookup's own refusal arrives.
  const intercepted = Promise.withResolvers()
  await page.route(endpoint, route => intercepted.resolve(route), { times: 1 })
  await choice.click()
  const route = await intercepted.promise
  assert.deepEqual(route.request().postDataJSON(), detail)
  assert(await revokeProjectAccess(pool, owner, editor.id, editor.grantVersion))
  const refused = await route.fetch()
  assert.equal(refused.status(), 404)
  await route.fulfill({ response: refused })
  await Promise.race([ru.getByRole("alert").waitFor(), ru.waitFor({ state: "hidden" })])
  assert.doesNotMatch(await page.locator("body").innerText(), /10% discount|5% discount/)
  for (const request of [list, detail]) assert.equal((await post(request)).status(), 404)
  const denied = await page.request.get(url.href)
  assert.equal(denied.status(), 404)
  assert.doesNotMatch(await denied.text(), /volume discount|10% discount/)
} finally {
  await browser.close()
  await pool.end()
}
