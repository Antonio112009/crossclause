// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { changeOrganisationIsolation, listOrganisationIsolationEvents, readOrganisationIsolation } from "../../../src/server/organisation-isolation.ts"
import { createOrganisation, withOrganisationRead, withOrganisationWrite } from "../../../src/server/organisations.ts"
import { listProjectAccess } from "../../../src/server/project-access.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()

try {
  const owner = await browser.newPage()
  const editor = await browser.newPage()
  for (const page of [owner, editor]) page.setDefaultTimeout(7500)
  const button = (root, name) => root.getByRole("button", { name, exact: true })
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const organisation = owner.url()
  const organisationId = new URL(organisation).pathname.split("/")[2]
  const scope = { organisationId, actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID }
  const other = { ...scope, organisationId: randomUUID() }
  assert((await createOrganisation(pool, other, "Independent fixture company"))?.isolated)
  assert.deepEqual(await readOrganisationIsolation(pool, scope), { isolated: true, version: 1 })
  const checkbox = owner.getByRole("checkbox", { name: "Keep this organisation isolated" })
  const save = "Save isolation setting"
  assert.equal(await checkbox.isChecked(), true)
  const description = owner.getByText("Isolation blocks search and copying", { exact: false })
  assert.equal(await checkbox.getAttribute("aria-describedby"), await description.getAttribute("id"))
  assert.match(await description.textContent(), /Recipients retain existing independent copies.*system clipboard/)
  await owner.getByRole("link", { name: "Isolation history", exact: true }).click()
  const history = owner.getByRole("region", { name: "Isolation history" })
  await history.getByText("No isolation changes in this part of the history.").waitFor()
  await owner.goto(organisation)
  await checkbox.uncheck()
  await button(owner, save).click()
  await owner.getByText("Off", { exact: true }).waitFor()
  assert.deepEqual(await readOrganisationIsolation(pool, scope), { isolated: false, version: 2 })
  assert.deepEqual(await readOrganisationIsolation(pool, other), { isolated: true, version: 1 })

  await owner.getByLabel("Project name").fill("Isolation permissions fixture")
  await button(owner, "Create project").click()
  await owner.getByRole("heading", { name: "Isolation permissions fixture", level: 1 }).waitFor()
  const project = owner.url()
  const projectId = new URL(project).pathname.split("/").at(-1)
  await owner.goto(project + "/people")
  const invitee = { email: "editor@example.test", name: "Isolation Editor", role: "editor", password }
  await registerColleague(owner, editor, invitee)
  await enrolFirstSession(editor, { origin, ...invitee })
  const person = (await listProjectAccess(pool, { ...scope, projectId })).find(item => item.email === invitee.email)
  assert(person)
  const editorScope = { ...scope, actorId: person.id }
  await editor.goto(organisation)
  await editor.getByRole("link", { name: "Isolation permissions fixture" }).waitFor()
  assert.equal(await editor.getByRole("checkbox", { name: "Keep this organisation isolated" }).count(), 0)
  assert.equal(await changeOrganisationIsolation(pool, editorScope, 2, true), "unavailable")
  assert.equal(await readOrganisationIsolation(pool, editorScope), null)

  const denied = [[editor, editorScope]]
  for (const role of ["reviewer", "reader"]) {
    const page = await browser.newPage()
    page.setDefaultTimeout(7500)
    const colleague = { email: role + "@example.test", name: "Isolation " + role, role, password }
    await registerColleague(owner, page, colleague)
    // The sign-in service limits how often one address may start authenticator setup.
    await new Promise(resolve => setTimeout(resolve, 11_000))
    await enrolFirstSession(page, { origin, ...colleague })
    const member = (await listProjectAccess(pool, { ...scope, projectId })).find(item => item.email === colleague.email)
    assert.equal(member?.role, role)
    const memberScope = { ...scope, actorId: member.id }
    await page.goto(organisation)
    await page.getByRole("link", { name: "Isolation permissions fixture" }).waitFor()
    assert.equal(await page.getByRole("checkbox", { name: "Keep this organisation isolated" }).count(), 0)
    assert.equal(await changeOrganisationIsolation(pool, memberScope, 2, true), "unavailable")
    assert.equal(await readOrganisationIsolation(pool, memberScope), null)
    denied.push([page, memberScope])
  }

  const audit = access => withOrganisationRead(pool, access, async client => (await client.query(`
    SELECT version, author_id AS author, previous_isolated AS previous, isolated
    FROM crossclause.organisation_isolation_event WHERE organisation_id = $1 ORDER BY version
  `, [organisationId])).rows)
  assert.deepEqual(await Promise.all([
    changeOrganisationIsolation(pool, scope, 1, false), changeOrganisationIsolation(pool, scope, 1, false),
  ]), ["saved", "saved"])
  assert.deepEqual(await audit(scope), [{ version: 2, author: scope.actorId, previous: true, isolated: false }])
  await assert.rejects(withOrganisationWrite(pool, scope, client => client.query(`
    UPDATE crossclause.organisation SET isolated = true WHERE organisation_id = $1
  `, [organisationId])), { code: "23514" })
  assert.deepEqual(await readOrganisationIsolation(pool, scope), { isolated: false, version: 2 })

  await owner.goto(organisation)
  await checkbox.check()
  await button(owner, save).click()
  await owner.getByText("On", { exact: true }).waitFor()
  assert.deepEqual(await readOrganisationIsolation(pool, scope), { isolated: true, version: 3 })
  assert.equal(await changeOrganisationIsolation(pool, scope, 1, false), "conflict")
  assert.deepEqual(await audit(scope), [
    { version: 2, author: scope.actorId, previous: true, isolated: false },
    { version: 3, author: scope.actorId, previous: false, isolated: true },
  ])
  const stored = await withOrganisationRead(pool, scope, async client => (await client.query(`
    SELECT changed_at AS "changedAt", now() AS now FROM crossclause.organisation_isolation_event
    WHERE organisation_id = $1 ORDER BY version
  `, [organisationId])).rows)
  assert.equal(stored.length, 2)
  assert(stored[0].changedAt <= stored[1].changedAt && stored[1].changedAt <= stored[1].now)
  assert(stored[1].now - stored[0].changedAt < 120_000)
  for (const [page, memberScope] of denied) {
    assert.deepEqual(await audit(memberScope), [])
    assert.deepEqual(await listOrganisationIsolationEvents(pool, memberScope, null), { events: [], earlier: null })
    await page.reload()
    await page.getByRole("link", { name: "Isolation permissions fixture" }).waitFor()
    assert.equal(await page.getByRole("link", { name: "Isolation history", exact: true }).count(), 0)
    assert.equal((await page.request.get(organisation + "/security")).status(), 404)
  }

  await owner.getByRole("link", { name: "Isolation history", exact: true }).click()
  const rows = history.getByRole("listitem")
  await rows.nth(1).waitFor()
  assert.equal(await rows.count(), 2)
  assert.match(await rows.nth(0).textContent(), /Isolation changed from off to on.*Setting version 3.*UTC.*Browser Owner/)
  assert.match(await rows.nth(1).textContent(), /Isolation changed from on to off.*Setting version 2.*UTC.*Browser Owner/)
  assert.match(await rows.nth(0).locator("time").getAttribute("datetime"), /^\d{4}-\d{2}-\d{2}T.*Z$/)
  await rows.nth(0).getByText("Event details", { exact: true }).click()
  await rows.nth(0).getByText(scope.actorId, { exact: true }).waitFor()

  await owner.goto(`${origin}/workspace/${other.organisationId}/security`)
  await history.getByText("No isolation changes in this part of the history.").waitFor()
  for (let version = 3; version <= 26; version += 1) {
    assert.equal(await changeOrganisationIsolation(pool, scope, version, version % 2 === 0), "saved")
  }
  await owner.goto(organisation + "/security")
  await rows.nth(24).waitFor()
  assert.equal(await rows.count(), 25)
  await rows.nth(0).getByText("Setting version 27", { exact: false }).waitFor()
  await history.getByRole("link", { name: "Earlier isolation changes" }).click()
  await history.getByRole("link", { name: "Latest isolation changes" }).waitFor()
  await rows.nth(0).getByText(/^Setting version 2 ·/).waitFor()
  assert.equal(await rows.count(), 1)
  await history.getByRole("link", { name: "Latest isolation changes" }).click()
  await rows.nth(0).getByText("Setting version 27", { exact: false }).waitFor()
  assert.equal(await rows.count(), 25)

  await owner.goto(organisation)
  assert.equal(await checkbox.isChecked(), true)
  assert.equal(await changeOrganisationIsolation(pool, scope, 27, false), "saved")
  assert.equal(await changeOrganisationIsolation(pool, scope, 28, true), "saved")
  await checkbox.uncheck()
  await button(owner, save).click()
  await owner.getByRole("alert").filter({ hasText: "Isolation changed. Reload the page before changing it again." }).waitFor()
  assert.deepEqual(await readOrganisationIsolation(pool, scope), { isolated: true, version: 29 })
  assert.equal((await audit(scope)).length, 28)
  await owner.reload()
  assert.equal(await checkbox.isChecked(), true)
  await checkbox.uncheck()
  await button(owner, save).click()
  await owner.getByText("Off", { exact: true }).waitFor()
  assert.deepEqual(await readOrganisationIsolation(pool, scope), { isolated: false, version: 30 })
  assert.deepEqual((await audit(scope)).at(-1), { version: 30, author: scope.actorId, previous: true, isolated: false })
  for (const [page] of denied) assert.equal((await page.request.get(project)).status(), 200)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
