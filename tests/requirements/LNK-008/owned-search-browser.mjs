// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { parseWorkspaceSearch } from "../../../src/lib/workspace-search.ts"
import { createClauseNote } from "../../../src/server/contract-notes.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { createOrganisation } from "../../../src/server/organisations.ts"
import { changeOrganisationIsolation, readOrganisationIsolation } from "../../../src/server/organisation-isolation.ts"
import { createProject, setProjectArchived } from "../../../src/server/projects.ts"
import { listProjectAccess } from "../../../src/server/project-access.ts"
import { recheckOwnedSearchAccess, searchOwnedOrganisations } from "../../../src/server/owned-workspace-search.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { createInvitationLink, registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()

try {
  const owner = await browser.newPage()
  const colleaguePage = await browser.newPage()
  for (const page of [owner, colleaguePage]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const base = owner.url()
  const first = { organisationId: new URL(base).pathname.split("/")[2], actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID }
  const second = { ...first, organisationId: randomUUID() }
  const isolated = { ...first, organisationId: randomUUID() }
  assert(await createOrganisation(pool, second, "Second owner workspace"))
  assert(await createOrganisation(pool, isolated, "Isolated owner workspace"))

  async function share(scope, enabled) {
    const current = await readOrganisationIsolation(pool, scope)
    assert(current)
    assert.equal(await changeOrganisationIsolation(pool, scope, current.version, !enabled), "saved")
  }
  async function fixture(scope, label) {
    const target = { ...scope, projectId: randomUUID(), contractId: randomUUID() }
    const project = "Sharedtrial " + label + " project"
    const title = "Sharedtrial " + label + " agreement"
    assert(await createProject(pool, target, target.projectId, project))
    assert(await createContract(pool, target, title))
    const { draft } = await readContract(pool, target)
    const clause = draft.order[0]
    draft.clauses[clause].content[0].content = [{ type: "text", text: "Sharedtrial wording from the " + label + " workspace." }]
    const version = await saveContract(pool, target, { base: 1, requestId: randomUUID(), draft })
    assert.equal(version.status, "saved")
    return { ...target, title, clause, revision: version.revision,
      projectUrl: origin + "/workspace/" + scope.organisationId + "/projects/" + target.projectId }
  }

  await share(first, true)
  await share(second, true)
  const alpha = await fixture(first, "primary")
  const beta = await fixture(second, "secondary")
  const hidden = await fixture(isolated, "isolated")
  const archived = await fixture(second, "archived")
  assert.equal(await setProjectArchived(pool, archived, 1, true), "saved")
  assert(await createClauseNote(pool, beta, {
    id: randomUUID(), revision: beta.revision, clause: beta.clause, reason: "client", body: "Sharedtrial private discussion.",
  }))
  const colleague = { email: "assistant-reader@example.test", name: "Synthetic Search Reader", role: "reader", password }
  await owner.goto(alpha.projectUrl + "/people")
  await registerColleague(owner, colleaguePage, colleague)
  await enrolFirstSession(colleaguePage, { origin, ...colleague })
  const access = (await listProjectAccess(pool, alpha)).find(person => person.email === colleague.email)
  assert(access)
  const onlyInvited = { actorId: access.id, organisationId: randomUUID() }
  assert(await createOrganisation(pool, onlyInvited, "Workspace where I am a guest"))
  await share(onlyInvited, true)
  const guest = await fixture(onlyInvited, "guest")
  await colleaguePage.goto(guest.projectUrl + "/people")
  const guestInvitation = await createInvitationLink(colleaguePage, { email: "owner@example.test", role: "reader" })
  await owner.goto(guestInvitation)
  await owner.getByRole("button", { name: "Accept invitation", exact: true }).click()
  await owner.waitForURL(guest.projectUrl)

  await owner.goto(base + "/search")
  await owner.getByRole("link", { name: "Search my organisations", exact: true }).click()
  await owner.getByRole("heading", { name: "Search my organisations", exact: true }).waitFor()
  assert.equal(await owner.locator("form.workspace-search-form").getAttribute("method"), "post")
  const checkbox = name => owner.getByRole("checkbox", { name, exact: true })
  assert(await checkbox("Browser Fixture Studio").isChecked())
  assert.equal(await checkbox("Isolated owner workspace").count(), 0)
  assert.equal(await checkbox("Workspace where I am a guest").count(), 0)
  await checkbox("Second owner workspace").check()
  await owner.getByLabel("Words or quoted phrase", { exact: true }).fill("sharedtrial")
  await owner.getByRole("button", { name: "Search", exact: true }).click()
  const source = owner.getByRole("region", { name: "Second owner workspace", exact: true })
  const betaContract = source.getByRole("link", { name: /Sharedtrial secondary agreement/ })
  await betaContract.waitFor()
  const path = new URL(beta.projectUrl).pathname + "/contracts/" + beta.contractId
  assert.equal(await betaContract.getAttribute("href"), path + "?revision=" + beta.revision)
  const clauseLink = source.locator('a[href*="&clause="]')
  assert.equal(await clauseLink.getAttribute("href"), path + "?revision=" + beta.revision + "&clause=" + beta.clause)
  assert.equal(await owner.getByText(hidden.title, { exact: true }).count(), 0)
  assert.equal(await owner.getByText(archived.title, { exact: true }).count(), 0)
  assert.equal(await owner.getByText(/Sharedtrial private discussion/).count(), 0)
  assert.equal(new URL(owner.url()).search, "")
  assert.equal(await owner.getByText(guest.title, { exact: true }).count(), 0)
  assert.equal((await colleaguePage.request.get(base + "/search/organisations")).status(), 404)

  const selected = new Set([first.organisationId, second.organisationId])
  const query = parseWorkspaceSearch("sharedtrial")
  assert(query)
  const initial = await searchOwnedOrganisations(pool, first, selected, query, true, async () => true)
  assert(initial.access)
  assert.deepEqual(new Set(await recheckOwnedSearchAccess(pool, first, initial.access, true)), selected)
  const check = owner.waitForResponse(item => item.request().method() === "POST" && item.url() === base + "/search/organisations")
  const changed = await searchOwnedOrganisations(pool, first, selected, query, true, async () => {
    await share(second, false)
    return true
  })
  assert.deepEqual(changed.groups.map(group => group.organisationId), [first.organisationId])
  assert.equal(changed.omitted, true)
  assert(!JSON.stringify(changed).includes(beta.title))
  assert.deepEqual(await recheckOwnedSearchAccess(pool, first, initial.access, true), [first.organisationId])
  const periodicResponse = await check
  assert.equal(periodicResponse.status(), 200)
  assert(!periodicResponse.request().postData()?.includes("sharedtrial"))
  await source.waitFor({ state: "hidden", timeout: 15_000 })
  await owner.getByRole("region", { name: "Browser Fixture Studio", exact: true })
    .getByRole("link", { name: /Sharedtrial primary agreement/ }).waitFor()
  await owner.getByText("Some selected organisations are no longer available for this search.", { exact: true }).waitFor()

  assert.equal(await owner.getByLabel("Words or quoted phrase", { exact: true }).inputValue(), "sharedtrial")
  assert.equal(await checkbox("Second owner workspace").isChecked(), true)
  const response = owner.waitForResponse(item => item.request().method() === "POST" &&
    item.url() === base + "/search/organisations")
  await owner.getByRole("button", { name: "Search", exact: true }).click()
  assert.equal((await response).status(), 200)
  await owner.getByText("Some selected organisations are no longer available for this search.", { exact: true }).waitFor()
  await source.waitFor({ state: "hidden" })
  await share(second, true)
  assert.deepEqual(await recheckOwnedSearchAccess(pool, first, initial.access, true), [first.organisationId])
  const searchUrl = base + "/search/organisations"
  const resumedQueries = []
  const observeQuery = request => {
    if (request.method() === "POST" && request.url() === searchUrl && request.postData()?.includes("sharedtrial")) {
      resumedQueries.push(request)
    }
  }
  owner.on("request", observeQuery)
  const primaryContract = owner.getByRole("link", { name: /Sharedtrial primary agreement/ })
  const focusCheck = owner.waitForResponse(item => item.request().method() === "POST" && item.url() === searchUrl)
  await owner.evaluate(() => window.dispatchEvent(new Event("focus")))
  const focusResponse = await focusCheck
  assert.equal(focusResponse.status(), 200)
  assert(!focusResponse.request().postData()?.includes("sharedtrial"))
  await primaryContract.waitFor()
  await source.waitFor({ state: "hidden" })

  await owner.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })))
  await primaryContract.waitFor({ state: "hidden" })
  await owner.getByRole("status").filter({ hasText: "Rechecking access to these results…" }).waitFor()
  const restoreCheck = owner.waitForResponse(item => item.request().method() === "POST" && item.url() === searchUrl)
  await owner.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })))
  const restoreResponse = await restoreCheck
  assert.equal(restoreResponse.status(), 200)
  assert(!restoreResponse.request().postData()?.includes("sharedtrial"))
  await primaryContract.waitFor()
  await source.waitFor({ state: "hidden" })
  owner.off("request", observeQuery)
  assert.equal(resumedQueries.length, 0)

  await owner.getByRole("button", { name: "Search", exact: true }).click()
  await betaContract.waitFor()
  const unavailable = owner.getByRole("alert").filter({ hasText: "This combined search is unavailable." })
  const blockChecks = route => route.request().method() === "POST" ? route.abort() : route.continue()
  await owner.route(searchUrl, blockChecks)
  await unavailable.waitFor({ timeout: 15_000 })
  assert.equal(await owner.getByRole("link", { name: /Sharedtrial (primary|secondary) agreement/ }).count(), 0)
  await owner.unroute(searchUrl, blockChecks)
  await owner.getByRole("button", { name: "Search", exact: true }).click()
  await betaContract.waitFor()
  const originChanged = await searchOwnedOrganisations(pool, first, selected, query, true, async () => {
    await share(first, false)
    return true
  })
  assert.deepEqual(originChanged, { issue: "unavailable" })
  await unavailable.waitFor({ timeout: 15_000 })
  assert.equal(await owner.getByRole("link", { name: /Sharedtrial (primary|secondary) agreement/ }).count(), 0)
  assert.equal((await owner.request.get(searchUrl)).status(), 404)
  assert.equal((await owner.request.get(alpha.projectUrl)).status(), 200)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
