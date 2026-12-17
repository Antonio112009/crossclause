// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { createOrganisation, listOrganisationMembers, withOrganisationRead } from "../../../src/server/organisations.ts"
import { listProjectAccess } from "../../../src/server/project-access.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()

try {
  const owner = await browser.newPage()
  const reader = await browser.newPage()
  for (const page of [owner, reader]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const org = owner.url()
  const scope = { organisationId: new URL(org).pathname.split("/")[2], actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID,
    projectId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Synthetic membership project"))
  const project = `${org}/projects/${scope.projectId}`
  const member = { email: "member-directory-reader@example.test", name: "Synthetic directory participant", role: "reader", password }
  await owner.goto(project + "/people")
  await registerColleague(owner, reader, member)
  await enrolFirstSession(reader, { origin, ...member })
  await owner.goto(org)
  await owner.getByRole("link", { name: "Members", exact: true }).click()
  await owner.waitForURL(org + "/members")
  const table = owner.getByRole("table", { name: "Members", exact: true })
  await table.getByRole("rowheader", { name: "Browser Owner", exact: true }).waitFor()
  const participant = table.getByRole("row").filter({ hasText: member.name })
  await participant.getByRole("rowheader", { name: member.name, exact: true }).waitFor()
  await participant.getByRole("cell", { name: /^reader$/i }).waitFor()
  assert.match(await participant.locator("time").getAttribute("datetime"), /^\d{4}-\d{2}-\d{2}T/)

  await reader.goto(org)
  assert.equal(await reader.getByRole("link", { name: "Members", exact: true }).count(), 0)
  assert.equal((await reader.request.get(org + "/members")).status(), 404)
  const access = await listProjectAccess(pool, scope)
  const readerId = access.find(person => person.email === member.email)?.id
  assert(readerId)
  assert.deepEqual(await listOrganisationMembers(pool, { ...scope, actorId: readerId }), [])

  const other = { ...scope, organisationId: randomUUID() }
  assert(await createOrganisation(pool, other, "Synthetic separate workspace"))
  await owner.goto(`${origin}/workspace/${other.organisationId}/members`)
  await table.getByRole("rowheader", { name: "Browser Owner", exact: true }).waitFor()
  assert.equal(await participant.count(), 0)
  const outsideScope = await withOrganisationRead(pool, other, client =>
    client.query("SELECT FROM crossclause.list_organisation_members($1)", [scope.organisationId]))
  assert.equal(outsideScope.rowCount, 0)

  assert.equal((await reader.request.get(project)).status(), 200)
  await owner.goto(project + "/people")
  const remove = owner.getByRole("button", { name: "Remove access for " + member.name, exact: true })
  await remove.click()
  await remove.waitFor({ state: "hidden" })
  assert.equal((await reader.request.get(project)).status(), 404)
  await owner.goto(org + "/members")
  await participant.getByRole("rowheader", { name: member.name, exact: true }).waitFor()
} finally {
  await Promise.all([browser.close(), pool.end()])
}
