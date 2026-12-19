// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { setTimeout as delay } from "node:timers/promises"
import { Pool } from "pg"
import { chromium } from "playwright"
import { changeContractGoverningLaw, createContract } from "../../../src/server/contracts.ts"
import { listDraftingDecisions, recordDraftingDecision } from "../../../src/server/drafting-decisions.ts"
import { listProjectAccess, revokeProjectAccess } from "../../../src/server/project-access.ts"
import { createProject, readProjectSettings, setProjectArchived } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const currentAnswer = "The violet compass is outside scope."
const previousAnswer = "The maple lantern is outside scope."
const question = "scope-exclusions"
const results = page => page.getByRole("region", { name: "Drafting decisions", exact: true })

async function search(page, query) {
  await page.getByLabel("Words or quoted phrase", { exact: true }).fill(query)
  const button = page.getByRole("button", { name: "Search", exact: true })
  const [response] = await Promise.all([
    page.waitForResponse(item => item.request().method() === "POST" && Boolean(item.request().headers()["next-action"])),
    button.click(),
  ])
  await response.finished()
  await button.waitFor()
}

async function noMatch(page) {
  await page.getByText("No matches. Try different words or another project.", { exact: true }).waitFor()
  assert.equal(await results(page).count(), 0)
}

try {
  const owner = await browser.newPage()
  owner.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = owner.url()
  const organisationId = new URL(workspace).pathname.split("/")[2]
  const scope = { organisationId, actorId, projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Visible decision project"))
  assert(await createContract(pool, scope, "Synthetic statement of work", { id: "sow", version: 1 }))
  const first = randomUUID()
  const entry = randomUUID()
  assert.equal(await recordDraftingDecision(pool, scope, {
    id: first, replaces: null, revision: 1, question, state: "answered", body: previousAnswer,
  }), "saved")
  const saved = await changeContractGoverningLaw(pool, scope, {
    requestId: randomUUID(), base: 1, law: { code: "EW", customName: null },
  })
  assert.equal(saved.revision, 2)
  assert.equal(await recordDraftingDecision(pool, scope, {
    id: entry, replaces: first, revision: 2, question, state: "answered", body: currentAnswer,
  }), "saved")
  const [decision] = await listDraftingDecisions(pool, scope)
  assert(decision?.clause)

  const hidden = { ...scope, projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, hidden, hidden.projectId, "Restricted decision project"))
  assert(await createContract(pool, hidden, "Restricted statement of work", { id: "sow", version: 1 }))
  assert.equal(await recordDraftingDecision(pool, hidden, {
    id: randomUUID(), replaces: null, revision: 1, question, state: "answered", body: "A violet compass position is confidential.",
  }), "saved")

  const project = workspace + "/projects/" + scope.projectId
  const contract = project + "/contracts/" + scope.contractId
  const history = contract + "/decisions?" + new URLSearchParams({ question, entry })
  const searchHref = workspace + "/search"
  const members = new Map()
  async function enrol(role) {
    const page = await browser.newPage()
    page.setDefaultTimeout(7500)
    const invitee = { name: "Synthetic " + role, email: `drafting-${role}@example.test`, role, password }
    await owner.goto(project + "/people")
    await registerColleague(owner, page, invitee)
    await enrolFirstSession(page, { origin, ...invitee })
    members.set(role, { page, invitee })
  }
  await enrol("editor")
  await enrol("reader")
  const lastEnrolment = performance.now()

  await owner.goto(searchHref + "?project=" + scope.projectId)
  await search(owner, '"violet compass"')
  await owner.getByText("1 match found.", { exact: true }).waitFor()
  const match = results(owner).getByRole("link", { name: /Synthetic statement of work/ })
  await match.getByText(/Revision 2/).waitFor()
  await match.getByText(/violet compass/i).waitFor()
  assert.equal(new URL(await match.getAttribute("href"), origin).href, history)
  await match.click()
  await owner.waitForURL(history)
  const events = owner.getByRole("list", { name: "Recorded decisions", exact: true })
  await events.getByText(currentAnswer, { exact: true }).waitFor()
  assert.equal(await events.getByText(previousAnswer, { exact: true }).count(), 0)
  assert.equal(await events.getByRole("link", { name: "Open recorded clause in revision 2", exact: true }).getAttribute("href"),
    new URL(contract).pathname + `?revision=2&clause=${decision.clause}`)
  await owner.getByRole("link", { name: "All decisions for this question", exact: true }).click()
  await events.getByText(previousAnswer, { exact: true }).waitFor()
  const absent = new URL(history)
  absent.searchParams.set("entry", randomUUID())
  assert.equal((await owner.request.get(absent.href)).status(), 404)

  const { page: editor, invitee } = members.get("editor")
  await editor.goto(searchHref)
  await search(editor, '"maple lantern"')
  await noMatch(editor)
  await search(editor, '"violet compass"')
  await editor.getByText("1 match found.", { exact: true }).waitFor()
  assert.equal(await results(editor).getByRole("link").count(), 1)
  const day = new Date(decision.recordedAt)
  const from = editor.getByLabel("From date (UTC)", { exact: true })
  const to = editor.getByLabel("To date (UTC)", { exact: true })
  await from.fill(day.toISOString().slice(0, 10))
  await to.fill(day.toISOString().slice(0, 10))
  await search(editor, '"violet compass"')
  await editor.getByText("1 match found.", { exact: true }).waitFor()
  await to.fill("")
  await from.fill(new Date(day.getTime() + 86_400_000).toISOString().slice(0, 10))
  await search(editor, '"violet compass"')
  await noMatch(editor)
  await from.fill("")
  assert.equal((await editor.request.get(history)).status(), 200)

  await delay(Math.max(0, 10_100 - (performance.now() - lastEnrolment)))
  await enrol("reviewer")
  for (const role of ["reviewer", "reader"]) {
    const { page } = members.get(role)
    await page.goto(searchHref)
    await search(page, '"violet compass"')
    await noMatch(page)
    assert.equal((await page.request.get(history)).status(), 404)
  }

  const settings = await readProjectSettings(pool, scope)
  assert.equal(await setProjectArchived(pool, scope, settings.version, true), "saved")
  await search(editor, '"violet compass"')
  await noMatch(editor)
  await editor.getByRole("checkbox", { name: "Include archived projects", exact: true }).check()
  await search(editor, '"violet compass"')
  await results(editor).getByText(/Archived project/).waitFor()
  assert.equal((await editor.request.get(history)).status(), 200)
  const archived = await readProjectSettings(pool, scope)
  assert.equal(await setProjectArchived(pool, scope, archived.version, false), "saved")
  const grant = (await listProjectAccess(pool, scope)).find(member => member.email === invitee.email)
  assert(grant)
  assert(await revokeProjectAccess(pool, scope, grant.id, grant.grantVersion))
  await search(editor, '"violet compass"')
  await noMatch(editor)
  assert.equal((await editor.request.get(history)).status(), 404)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
