// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { contractTabStorageKey } from "../../../src/lib/contract-tabs.ts"
import { createContract } from "../../../src/server/contracts.ts"
import { listProjectAccess, revokeProjectAccess } from "../../../src/server/project-access.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { createInvitationLink, registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
try {
  const owner = await browser.newPage()
  const editor = await browser.newPage({ hasTouch: true, viewport: { width: 834, height: 1112 } })
  for (const page of [owner, editor]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const organisation = new URL(owner.url()).pathname
  const organisationId = organisation.split("/")[2]
  const title = "Design services agreement for the visitor centre"
  async function project(name) {
    const scope = { organisationId, actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID,
      projectId: randomUUID(), contractId: randomUUID() }
    assert(await createProject(pool, scope, scope.projectId, name))
    assert(await createContract(pool, scope, title))
    const path = organisation + "/projects/" + scope.projectId
    return { name, scope, path, contract: path + "/contracts/" + scope.contractId, label: title + " · " + name }
  }
  const first = await project("Mercury")
  const second = await project("Neptune")
  const colleague = { name: "Project editor", email: "editor@example.test", role: "editor", password }
  await owner.goto(origin + first.path + "/people")
  await registerColleague(owner, editor, colleague)
  await enrolFirstSession(editor, { origin, ...colleague })
  await owner.goto(origin + second.path + "/people")
  await editor.goto(await createInvitationLink(owner, colleague))
  await editor.getByRole("button", { name: "Accept invitation", exact: true }).click()
  await editor.waitForURL(origin + second.path)
  const grant = (await listProjectAccess(pool, second.scope)).find(person => person.email === colleague.email)
  assert(grant)
  const key = contractTabStorageKey(grant.id, organisationId)
  const tabs = editor.getByRole("navigation", { name: "Open contracts" })
  const link = name => tabs.getByRole("link", { name, exact: true })
  await editor.goto(origin + first.contract)
  await editor.waitForFunction(key => localStorage.getItem(key), key)
  assert.equal(await link(title).getAttribute("title"), first.label)
  await editor.goto(origin + second.contract)
  for (const target of [first, second]) {
    const tab = link(target.label)
    const projectName = tab.getByText(target.name, { exact: true })
    await projectName.waitFor()
    await editor.evaluate(() => document.fonts.ready)
    assert(await projectName.evaluate(label => label.scrollWidth <= label.clientWidth))
    assert.equal(await tab.getAttribute("title"), target.label)
    await tabs.getByRole("button", { name: "Close " + target.label, exact: true }).waitFor()
  }
  assert.equal(await link("Compare with " + first.label + " in a new tab").count(), 1)
  assert.deepEqual(await editor.evaluate(key => JSON.parse(localStorage.getItem(key)), key), [first.contract, second.contract])
  await link(first.label).tap()
  await editor.waitForURL(origin + first.contract)
  await link(second.label).waitFor()
  await editor.setViewportSize({ width: 1280, height: 800 })
  const palette = editor.getByRole("dialog")
  const destination = name => palette.getByRole("button", { name, exact: true })
  await editor.keyboard.press("Control+k")
  await palette.getByRole("searchbox").fill("tab neptune")
  await destination(second.label).waitFor()
  await editor.keyboard.press("Enter")
  await editor.waitForURL(origin + second.contract)
  await link(first.label).click()
  await editor.waitForURL(origin + first.contract)
  await link(second.label).waitFor()

  const otherView = key + ":view:" + second.contract
  assert(await editor.evaluate(key => sessionStorage.getItem(key), otherView))

  // A failed access check hides the other tab without losing the identifier for a retry.
  const catalogue = origin + "/api/organisations/" + organisationId + "/contract-tabs?*"
  await editor.route(catalogue, route => route.abort())
  const failure = editor.waitForEvent("requestfailed", { predicate: request => request.url().includes("/contract-tabs?") })
  await editor.evaluate(() => window.dispatchEvent(new Event("focus")))
  await failure
  await link(second.label).waitFor({ state: "detached" })
  await link(title).waitFor()
  await editor.unroute(catalogue)
  await editor.evaluate(() => window.dispatchEvent(new Event("focus")))
  await link(second.label).waitFor()
  await editor.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })))
  await link(second.label).waitFor({ state: "detached" })
  await editor.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })))
  await link(second.label).waitFor()

  await editor.keyboard.press("Control+k")
  await destination(second.label).waitFor()
  assert(await revokeProjectAccess(pool, second.scope, grant.id, grant.grantVersion))
  const recheck = editor.waitForResponse(catalogue)
  await editor.evaluate(() => window.dispatchEvent(new Event("focus")))
  const response = await recheck
  assert.equal(response.status(), 200)
  assert.deepEqual(await response.json(), { tabs: [{ href: first.contract, title, projectName: first.name, revision: null }] })
  await editor.waitForFunction(({ key, path }) => localStorage.getItem(key) === JSON.stringify([path]), { key, path: first.contract })
  assert(!(await palette.innerHTML()).includes(second.name))
  assert.equal(await editor.evaluate(key => sessionStorage.getItem(key), otherView), null)
  assert(!(await tabs.innerHTML()).includes(second.name))
  await editor.keyboard.press("Escape")
  assert.equal(await link(title).getAttribute("aria-current"), "page")
  assert.equal(editor.url(), origin + first.contract)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
