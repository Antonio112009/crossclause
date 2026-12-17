// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { changeOrganisationIsolation, readOrganisationIsolation } from "../../../src/server/organisation-isolation.ts"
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
  assert.deepEqual(await audit(editorScope), [])
  assert.equal((await editor.request.get(project)).status(), 200)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
