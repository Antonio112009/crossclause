// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { withOrganisationWrite } from "../../../src/server/organisations.ts"
import { listProjectAccess } from "../../../src/server/project-access.ts"
import { listProjectHolds, saveProjectHold } from "../../../src/server/project-holds.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const button = (parent, name) => parent.getByRole("button", { name, exact: true })

try {
  const ownerContext = await browser.newContext()
  const owner = await ownerContext.newPage()
  const editor = await browser.newPage()
  for (const page of [owner, editor]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const organisation = owner.url()
  const organisationId = new URL(organisation).pathname.split("/")[2]
  const projectId = randomUUID()
  const scope = { organisationId, projectId, actorId }
  const project = `${organisation}/projects/${projectId}`
  const settings = `${project}/settings`
  assert(await createProject(pool, scope, projectId, "Synthetic preservation fixture"))
  await owner.goto(`${project}/people`)
  const invitee = { email: "editor@example.test", name: "Preservation fixture editor", role: "editor", password }
  await registerColleague(owner, editor, invitee)
  await enrolFirstSession(editor, { origin, ...invitee })
  const [access] = await listProjectAccess(pool, scope)
  const editorScope = { ...scope, actorId: access.id }
  assert.equal((await editor.request.get(settings)).status(), 404)
  assert.equal(await saveProjectHold(pool, editorScope, { base: 0, requestId: randomUUID(), active: true, reason: "Denied" }), "unavailable")

  await owner.goto(settings)
  const hold = owner.getByRole("region", { name: "Preservation hold", exact: true })
  const reason = hold.getByLabel("Hold reason", { exact: true })
  await hold.getByText("No active hold", { exact: true }).waitFor()
  await reason.fill("Preserve the synthetic project records during review.")
  await button(hold, "Place hold").click()
  const activeHold = hold.getByText("Hold active", { exact: true })
  await activeHold.or(hold.getByRole("alert")).waitFor()
  assert(await activeHold.isVisible(), await hold.innerText())
  await button(owner, "Archive project").click()
  await owner.getByText("Archived · Read only", { exact: true }).waitFor()
  await hold.getByText("Hold active", { exact: true }).waitFor()
  const staleSettings = await ownerContext.newPage()
  staleSettings.setDefaultTimeout(7500)
  await staleSettings.goto(settings)
  const staleHold = staleSettings.getByRole("region", { name: "Preservation hold", exact: true })
  await button(staleHold, "Release hold").waitFor()
  await reason.fill("The synthetic review has finished.")
  await button(hold, "Release hold").click()
  await hold.getByText("No active hold", { exact: true }).waitFor()

  const requests = ["Preserve records for test A.", "Preserve records for test B."].map(reason => ({
    base: 2, requestId: randomUUID(), active: true, reason,
  }))
  const outcomes = await Promise.all(requests.map(input => saveProjectHold(pool, scope, input)))
  assert.deepEqual(outcomes.toSorted(), ["conflict", "saved"])
  const winner = requests[outcomes.indexOf("saved")]
  assert.equal(await saveProjectHold(pool, scope, winner), "saved")
  const staleReason = staleHold.getByLabel("Hold reason", { exact: true })
  const draftReason = "Pending review from a second tab."
  await staleReason.fill(draftReason)
  await button(staleHold, "Release hold").click()
  const conflict = staleHold.getByRole("alert").filter({ hasText: "The hold changed." })
  await conflict.waitFor()
  assert.equal(await staleReason.inputValue(), draftReason)
  await staleSettings.close()
  assert.deepEqual((await listProjectHolds(pool, scope)).map(({ version, active, author }) => [version, active, author]), [
    [3, true, "Browser Owner"], [2, false, "Browser Owner"], [1, true, "Browser Owner"],
  ])
  assert.deepEqual(await listProjectHolds(pool, editorScope), [])
  await assert.rejects(withOrganisationWrite(pool, scope, client => client.query(`
    UPDATE crossclause.project_preservation_hold_event SET reason = 'Rewritten audit'
    WHERE organisation_id = $1 AND project_id = $2 AND version = 1
  `, [organisationId, projectId])), { code: "42501" })
  await owner.goto(settings)
  await hold.getByText("Hold active", { exact: true }).waitFor()
  await button(owner, "Restore project").click()
  await owner.getByText("Active", { exact: true }).waitFor()
  await hold.getByText("Hold active", { exact: true }).waitFor()
  await hold.getByText(winner.reason, { exact: true }).waitFor()
} finally {
  await Promise.all([browser.close(), pool.end()])
}
