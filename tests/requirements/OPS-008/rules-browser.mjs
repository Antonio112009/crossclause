// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { manageCompanyExperience } from "../../../src/server/company-experience.ts"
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
  const list = { action: "rules", conversation: before[0].id, revision: 1 }
  const response = await post(list)
  assert.equal(response.status(), 200)
  assert.match(response.headers()["cache-control"], /private, no-store/)
  assert.deepEqual((await response.json()).rules, [])
  const id = randomUUID()
  const customId = randomUUID()
  const spec = { topic: "payment", safeguards: ["deadline"], scope: "all" }
  const manage = async command => assert.equal((await manageCompanyExperience(pool, owner, command)).status, "ready")
  await manage({ action: "activate", id, version: 0, spec })
  await manage({ action: "propose", id: randomUUID(), version: 0, spec })
  const detail = { ...list, id, version: 1 }
  assert.equal((await (await post(detail)).json()).outcome, null)
  const custom = {
    title: "Return of data", event: "The supplier returns the data at exit.",
    risk: "The parties may disagree about whether the return was complete.",
    wording: "Data handback requires a signed receipt.", triggers: ["data handback"],
    criteria: [{ question: "How is return evidenced?", phrases: ["signed receipt"] }],
  }
  await manage({ action: "activate", id: customId, version: 0, reviewed: true,
    spec: { topic: "custom", scope: "all", safeguards: ["first"], custom } })
  const text = "Payment follows approval. Data handback requires a signed receipt."
  const payment = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] }
  const draft = { order: ["payment"], clauses: { payment } }
  assert.equal((await saveContract(pool, owner, { base: 1, requestId: randomUUID(), draft })).status, "saved")
  assert.equal((await post(detail)).status(), 404)
  list.revision = detail.revision = 2
  const directory = await (await post(list)).json()
  assert.deepEqual(directory.rules.map(rule => rule.id).sort(), [id, customId].sort())
  assert.doesNotMatch(JSON.stringify(directory), /questions|criteria|event|safeguards|wording|missing|signed receipt|risk/)
  const finding = await (await post(detail)).json()
  assert.deepEqual(finding.outcome, { status: "missing", missing: ["deadline"], clauses: [{ id: "payment", label: "1" }] })
  assert(!JSON.stringify(finding).includes(text))
  const privateRule = await (await post({ ...detail, id: customId })).json()
  assert.equal(privateRule.outcome.status, "matched")
  for (const value of [custom.risk, custom.wording, "triggers", "phrases", "signed receipt"]) {
    assert(!JSON.stringify(privateRule).includes(value))
  }
  for (const extra of [{ id }, { version: 1 }, { id, version: 0 }, { id, version: 1.2 }, { id, version: 2147483648 },
    { id: "invalid", version: 1 }, { scope: "organisation" }, { projectId: other.projectId }, { note: "secret" }, { provider: "model" }]) {
    assert.equal((await post({ ...list, ...extra })).status(), 400)
  }
  assert.equal((await post({ ...detail, conversation: randomUUID() })).status(), 404)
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
  const rules = button("Company rules")
  const search = picker.getByRole("searchbox")
  const late = picker.getByRole("button", { name: /Late payment/ })
  const prompt = "Check my printing agreement"
  await question.fill(prompt)
  await question.evaluate(el => el.setSelectionRange(6, 6))
  await question.press("@")
  await search.fill("pay")
  assert.deepEqual(sent, [])
  await rules.click()
  await late.waitFor()
  assert.deepEqual(sent, [list])
  await search.fill("missing rule")
  await picker.getByText("No matching rules.").waitFor()
  await search.fill("payment")
  await search.press("Enter")
  await picker.getByText("Safeguards missing").waitFor()
  assert.deepEqual(sent, [list, detail])
  assert.match(await picker.innerText(), /How many days are allowed/)
  assert.match(await picker.innerText(), /Rule v1/)
  assert.match(await picker.innerText(), /Saved revision 2/)
  const source = picker.getByRole("link", { name: /revision 2/ })
  assert.equal(await source.getAttribute("href"), new URL(href).pathname + "?revision=2&clause=payment")
  if (process.env.CROSSCLAUSE_TEST_PANEL_CAPTURE) await picker.screenshot({
    path: process.env.CROSSCLAUSE_TEST_PANEL_CAPTURE + "rule.png",
  })
  await button("Back to rules").click()
  await late.waitFor()
  assert.equal(await search.inputValue(), "payment")
  await button("Back to clauses").click()
  assert.equal(await search.inputValue(), "pay")
  await page.keyboard.press("Escape")
  await picker.waitFor({ state: "hidden" })
  assert.equal(await question.inputValue(), prompt)
  assert.equal(await question.evaluate(el => el.selectionStart), 6)

  await question.fill("Show company rules")
  assert.deepEqual(sent, [list, detail, list])
  await chat.getByRole("button", { name: "Company rules", exact: true }).press("Enter")
  await late.waitFor()
  assert.deepEqual(sent, [list, detail, list, list])
  await page.keyboard.press("Escape")
  await picker.waitFor({ state: "hidden" })
  assert.equal(await question.inputValue(), "Show company rules")
  await question.fill(prompt)

  // A check on the head must never look like evidence for older wording.
  await plus.click()
  const revision = picker.getByRole("combobox", { name: "Saved revision" })
  await revision.selectOption("1")
  await rules.click()
  await late.click()
  await picker.getByText("Safeguards missing").waitFor()
  assert.equal(await button("Inspect clause 1").count(), 0)
  assert.match(await source.getAttribute("href"), /revision=2&clause=payment$/)
  await button("Back to rules").click()
  await late.waitFor()
  await button("Back to clauses").click()
  assert.equal(await revision.inputValue(), "1")
  await page.keyboard.press("Escape")
  await picker.waitFor({ state: "hidden" })

  // Back out of a pending result, then select another rule. The request
  // is scoped to the open picker and must be cancelled on departure.
  await plus.click()
  await rules.click()
  await late.waitFor()
  const hold = Promise.withResolvers()
  await page.route(endpoint, async route => {
    await hold.promise
    await route.fulfill({ json: finding })
  }, { times: 1 })
  const delayed = page.waitForRequest(endpoint)
  await late.click()
  const request = await delayed
  const stopped = page.waitForEvent("requestfailed", candidate => candidate === request)
  try {
    await button("Back to rules").click()
    await late.waitFor()
    await picker.getByRole("button", { name: /Return of data/ }).click()
    await picker.getByText("Possible match").waitFor()
  } finally {
    hold.resolve()
  }
  await stopped
  assert.doesNotMatch(await picker.innerText(), /Safeguards missing/)
  await page.keyboard.press("Escape")
  await picker.waitFor({ state: "hidden" })

  await plus.click()
  await rules.click()
  await late.click()
  await button("Inspect clause 1").click()
  assert.equal(await picker.locator("blockquote").textContent(), text)
  await button("Attach whole clause").click()
  await chat.getByRole("button", { name: "Pin in this chat", exact: true }).click()
  await chat.getByRole("button", { name: "Omit once", exact: true }).click()
  await plus.click()
  await rules.click()
  await picker.getByRole("button", { name: /Return of data/ }).click()
  await picker.getByText("Possible match").waitFor()
  assert.match(await picker.innerText(), /How is return evidenced/)
  await button("Back to rules").click()
  await late.waitFor()
  await manage({ action: "activate", id, version: 1, spec: { ...spec, scope: "relevant" } })
  await late.click()
  await picker.getByRole("alert").waitFor()
  assert.doesNotMatch(await picker.innerText(), /How many days|Safeguards missing/)
  await button("Reload rules").click()
  await late.click()
  await picker.getByText("This rule version has not run on this revision.").waitFor()
  assert.match(await picker.innerText(), /Rule v2/)
  await page.keyboard.press("Escape")
  await chat.getByRole("button", { name: "Include now", exact: true }).waitFor()
  assert.equal(await question.inputValue(), prompt)
  assert.deepEqual(await sessions(), before)
  assert(sent.every(request => request.action === "rules" && !request.text && !request.query && !request.clause))
  assert.deepEqual(external, [])

  await page.goto(origin + "/workspace")
  await chooseLanguage(page, "ru")
  await page.getByRole("heading", { name: "Организации", exact: true, level: 1 }).waitFor()
  await page.goto(href + "#chat")
  await page.getByRole("button", { name: "Добавить источник", exact: true }).click()
  const ru = page.getByRole("dialog", { name: "Добавить источник" })
  await ru.getByRole("button", { name: "Правила компании", exact: true }).click()
  const rule = ru.getByRole("button", { name: /Задержка оплаты/ })
  await rule.waitFor()
  await manage({ action: "pause", id, version: 2 })
  await rule.click()
  await ru.getByRole("alert").waitFor()
  assert.equal((await post({ ...detail, version: 2 })).status(), 404)
  assert.deepEqual((await (await post(list)).json()).rules.map(item => item.id), [customId])
  assert(await revokeProjectAccess(pool, owner, editor.id, editor.grantVersion))
  for (const request of [list, { ...detail, id: customId }]) assert.equal((await post(request)).status(), 404)
} finally {
  await browser.close()
  await pool.end()
}
