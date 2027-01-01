// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { changeContractDraftingBrief, createContract } from "../../../src/server/contracts.ts"
import { listDraftingDecisions, recordDraftingDecision } from "../../../src/server/drafting-decisions.ts"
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
  for (const [question, state] of [["general-agreed-scope", "answered"], ["general-completion-evidence", "deferred"],
    ["general-missed-deadline", "inapplicable"]]) {
    assert.equal(await recordDraftingDecision(pool, current, {
      id: randomUUID(), question, state, body: "Confidential decision", replaces: null, revision: 1,
    }), "saved")
  }

  const page = await browser.newPage()
  await enrolFirstSession(page, { origin, email, password })
  const draft = scope => origin + "/workspace/" + organisationId + "/projects/" + scope.projectId + "/contracts/" + scope.contractId
  const endpoint = draft(current) + "/chat"
  const post = data => page.request.post(endpoint, { data, headers: { origin } })
  const sessions = async () => (await post({ action: "open" })).json()
  const before = await sessions()
  const request = { action: "questions", conversation: before[0].id, scope: "organisation", revision: 1 }
  const response = await post(request)
  assert.equal(response.status(), 200)
  assert.match(response.headers()["cache-control"], /private, no-store/)
  const directory = await response.json()
  assert.deepEqual(directory.drafts.map(item => item.title), ["Delivery schedule"])
  assert.equal(directory.drafts[0].questions.length, 3)
  for (const prompt of directory.drafts[0].questions) assert.deepEqual(Object.keys(prompt).sort(), ["id", "label", "needsReview"])
  for (const text of ["Confidential", "Restricted", "Unrelated", privateProject.projectId]) {
    assert(!JSON.stringify(directory).includes(text))
  }
  for (const extra of [{ text: "Secret" }, { projectId: privateProject.projectId }, { scope: "all" }, { provider: "model" }]) {
    assert.equal((await post({ ...request, ...extra })).status(), 400)
  }
  for (const changed of [{ conversation: randomUUID() }, { revision: 2 }]) {
    assert.equal((await post({ ...request, ...changed })).status(), 404)
  }
  await page.goto(draft(current) + "#chat")
  const chat = page.getByRole("region", { name: "Chat", exact: true })
  const button = name => chat.getByRole("button", { name, exact: true })
  const composer = chat.getByRole("textbox", { name: "Ask about this agreement", exact: true })
  const answer = chat.getByRole("region", { name: "Open drafting questions", exact: true })
  const lookup = "Какие вопросы ещё открыты в организации?"
  await composer.fill(lookup)
  await button("Organisation questions").waitFor()
  const sent = page.waitForRequest(r => r.url() === endpoint && r.method() === "POST")
  await composer.press("Control+Enter")
  assert.deepEqual((await sent).postDataJSON(), request)
  const total = count => answer.getByText(count + " open drafting questions", { exact: true })
  const empty = answer.getByText("No open drafting questions in this scope.", { exact: true })
  await total(3).waitFor()
  await button("Project questions").click()
  await empty.waitFor()
  await button("Organisation questions").click()
  await total(3).waitFor()
  const filter = answer.getByRole("searchbox")
  await filter.fill("Restricted")
  await answer.getByText("No matching questions.", { exact: true }).waitFor()
  await filter.fill("deadline")
  await answer.getByText("1 of 3", { exact: true }).waitFor()
  const deadline = "What should happen if a deadline is missed?"
  const link = answer.getByRole("link", { name: new RegExp(deadline.slice(0, -1)) })
  await link.waitFor()
  if (process.env.CROSSCLAUSE_TEST_PANEL_CAPTURE) await chat.screenshot({
    path: process.env.CROSSCLAUSE_TEST_PANEL_CAPTURE + "questions.png",
  })
  const popup = page.waitForEvent("popup")
  await link.click()
  const target = await popup
  await target.waitForURL(draft(other) + "#questions?id=general-missed-deadline")
  const panel = target.locator(".drafting-questions")
  const selected = panel.locator(".drafting-question")
  await selected.getByText(deadline, { exact: true }).waitFor()
  const all = panel.getByRole("button", { name: "All drafting questions" })
  await all.click()
  await panel.getByLabel("Guidance level").selectOption("Silent")
  await target.reload()
  await selected.getByText(deadline, { exact: true }).waitFor()
  assert.equal(await selected.count(), 1)
  await selected.getByText("Record a decision", { exact: true }).click()
  await selected.getByLabel("Answer or reason").fill("Private late delivery terms")
  await selected.getByRole("button", { name: "Save answer" }).click()
  const closed = panel.getByText("This question is no longer open.", { exact: true })
  await closed.waitFor()
  await target.reload()
  await closed.waitFor()
  await all.click()
  assert.equal(await panel.getByLabel("Guidance level").inputValue(), "Silent")
  await target.close()
  const refresh = () => button("Refresh questions").click()
  await refresh()
  await total(2).waitFor()
  assert.equal(await link.count(), 0)
  assert(!(await (await post(request)).text()).includes("Private late delivery terms"))
  const [decision] = await listDraftingDecisions(pool, other)
  assert.equal(await recordDraftingDecision(pool, other, { id: randomUUID(), question: decision.question,
    replaces: decision.id, revision: 1, state: "reopened", body: null }), "saved")
  await refresh()
  await total(3).waitFor()
  await link.waitFor()
  const revisiting = page.waitForEvent("popup")
  await link.click()
  const revisited = await revisiting
  const card = revisited.locator(".drafting-questions .drafting-question")
  await revisited.getByRole("button", { name: "All drafting questions" }).waitFor()
  await card.getByText("Record a decision", { exact: true }).click()
  const unfinished = card.getByLabel("Answer or reason")
  await unfinished.fill("Unfinished alternative deadline")
  const source = card.getByRole("link", { name: "Open recorded revision 1" })
  assert.equal(await source.getAttribute("target"), "_blank")
  const inspecting = revisited.waitForEvent("popup")
  await source.click()
  const reference = await inspecting
  await reference.waitForURL(draft(other) + "?revision=1")
  await reference.close()
  assert.equal(await unfinished.inputValue(), "Unfinished alternative deadline")
  await revisited.close()
  await page.route(endpoint, route => route.fulfill({ status: 503 }), { times: 1 })
  await refresh()
  await answer.getByRole("alert").waitFor()
  assert.equal(await link.count(), 0)
  assert.equal(await empty.count(), 0)
  assert.equal(await setProjectArchived(pool, other, 1, true), "saved")
  await refresh()
  await empty.waitFor()
  assert.equal(await setProjectArchived(pool, other, 2, false), "saved")
  await refresh()
  await link.waitFor()
  assert(await revokeProjectAccess(pool, other, id, grant.grantVersion))
  await refresh()
  await empty.waitFor()
  assert.doesNotMatch(await answer.innerText(), /Delivery schedule|Fulfilment/)
  await button("Back to chat").click()
  assert.equal(await composer.inputValue(), lookup)
  await button("Contract tools").click()
  await chat.getByRole("menuitem", { name: "Open drafting questions", exact: true }).click()
  await empty.waitFor()
  assert.equal(await button("Project questions").getAttribute("aria-pressed"), "true")
  await page.keyboard.press("Escape")
  await composer.waitFor()
  assert.deepEqual(await sessions(), before)

  // A dependent decision becomes open after the inspection period changes.
  assert.equal((await changeContractDraftingBrief(pool, current, {
    requestId: randomUUID(), base: 1, brief: { paymentTiming: "after-acceptance" },
  })).revision, 2)
  const period = randomUUID()
  for (const [key, question, body, replaces] of [
    [period, "payment-inspection-period", "Five days", null],
    [randomUUID(), "payment-inspection-no-response", "Private reminders", null],
    [randomUUID(), "payment-inspection-period", "Ten days", period],
  ]) {
    assert.equal(await recordDraftingDecision(pool, current, { id: key, question, state: "answered", revision: 2, replaces, body }), "saved")
  }
  assert.equal((await post(request)).status(), 404)
  const changed = await (await post({ ...request, revision: 2 })).json()
  assert.deepEqual(changed.drafts[0].questions.filter(item => item.needsReview).map(item => item.id), ["payment-inspection-no-response"])
  assert.doesNotMatch(JSON.stringify(changed), /Private|Ten days|Five days|after-acceptance|paymentTiming/)
  await page.goto(origin + "/workspace")
  await chooseLanguage(page, "ru")
  await page.getByRole("heading", { name: "Организации", exact: true, level: 1 }).waitFor()
  await page.goto(draft(current) + "#chat")
  const russian = page.getByRole("region", { name: "Чат", exact: true })
  await russian.getByRole("textbox", { name: "Задайте вопрос о договоре" }).fill("Which questions are still open in this project?")
  await russian.getByRole("button", { name: "Вопросы проекта", exact: true }).click()
  const review = russian.getByRole("link", { name: /Пересмотр после изменения срока/ })
  await review.waitFor()
  assert.doesNotMatch(await review.innerText(), /What should|Private reminders/)
  assert.match(await review.getAttribute("href"), /#questions\?id=payment-inspection-no-response$/)
} finally {
  await browser.close()
  await pool.end()
}
