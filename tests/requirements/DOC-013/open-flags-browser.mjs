// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { readDraft } from "../../../src/lib/contract.ts"
import { createClauseNote } from "../../../src/server/contract-notes.ts"
import { createContract, saveContract } from "../../../src/server/contracts.ts"
import { countOpenClauseFlags, listOpenClauseFlags } from "../../../src/server/open-clause-flags.ts"
import { changeOrganisationIsolation, readOrganisationIsolation } from "../../../src/server/organisation-isolation.ts"
import { createProject, setProjectArchived } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const browser = await chromium.launch()
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const button = (root, name) => root.getByRole("button", { name, exact: true })
const flags = page => page.getByRole("region", { name: "Open clause flags", exact: true })

try {
  const owner = await browser.newPage()
  const reviewer = await browser.newPage()
  for (const page of [owner, reviewer]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = owner.url()
  const scope = {
    organisationId: new URL(workspace).pathname.split("/")[2], actorId, projectId: randomUUID(), contractId: randomUUID(),
  }
  const other = { ...scope, projectId: randomUUID(), contractId: randomUUID() }
  const draft = readDraft(null)
  const title = "Synthetic contract with an open flag"
  for (const [context, project, name] of [[scope, "Shared flags project", title],
    [other, "Restricted flags project", "Synthetic restricted agreement"]]) {
    assert(await createProject(pool, context, context.projectId, project))
    assert(await createContract(pool, context, name))
    assert.equal((await saveContract(pool, context, { requestId: randomUUID(), base: 1, draft })).status, "saved")
  }
  const project = workspace + "/projects/" + scope.projectId
  const contract = project + "/contracts/" + scope.contractId
  const flag = { id: randomUUID(), revision: 2, clause: "services", body: "Clarify the scope with the customer.", reason: "client" }
  const restricted = { ...flag, id: randomUUID(), body: "Restricted project flag." }
  assert(await createClauseNote(pool, scope, flag))
  assert(await createClauseNote(pool, scope, { ...flag, id: randomUUID(), reason: "note", body: "Ordinary note." }))
  assert(await createClauseNote(pool, other, restricted))
  const isolation = await readOrganisationIsolation(pool, scope)
  if (isolation.isolated) assert.equal(await changeOrganisationIsolation(pool, scope, isolation.version, false), "saved")

  await owner.goto(origin + "/workspace")
  const count = owner.getByRole("link", { name: "2 open clause flags", exact: true })
  await count.click()
  await owner.waitForURL(workspace + "/questions#open-clause-flags")
  await flags(owner).getByRole("heading", { name: title, exact: true }).waitFor()
  await flags(owner).getByText(restricted.body, { exact: true }).waitFor()
  assert.equal(await flags(owner).getByText("Ordinary note.", { exact: true }).count(), 0)
  await flags(owner).locator('a[href$="#note-' + flag.id + '"]').click()
  await owner.waitForURL(contract + "/notes#note-" + flag.id)
  const thread = owner.locator("#note-" + flag.id)
  await button(thread, "Resolve discussion").click()
  await button(thread, "Reopen discussion").waitFor()
  assert.equal((await listOpenClauseFlags(pool, scope)).length, 1)
  await button(thread, "Reopen discussion").click()
  await button(thread, "Resolve discussion").waitFor()
  assert.equal(await countOpenClauseFlags(pool, scope), 2)

  await owner.goto(project + "/people")
  const invitee = { name: "Synthetic Flag Reviewer", email: "flag-reviewer@example.test", role: "reviewer", password }
  await registerColleague(owner, reviewer, invitee)
  await enrolFirstSession(reviewer, { origin, ...invitee })
  await owner.goto(contract + "/notes#note-" + flag.id)
  await thread.getByText("Assign discussion", { exact: true }).click()
  await thread.getByLabel("Assignee", { exact: true }).selectOption({ label: invitee.name })
  await button(thread, "Save assignee").click()
  await thread.getByText("Assigned to " + invitee.name, { exact: true }).waitFor()
  await reviewer.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await reviewer.getByRole("link", { name: "Open drafting questions", exact: true }).click()
  await flags(reviewer).getByText(flag.body, { exact: true }).waitFor()
  await flags(reviewer).getByText("Assigned to " + invitee.name, { exact: true }).waitFor()
  assert.equal(await flags(reviewer).getByText(restricted.body, { exact: true }).count(), 0)

  const moved = { ...draft, order: [...draft.order.filter(id => id !== "services"), "services"] }
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 2, draft: moved })).status, "saved")
  const directory = reviewer.url()
  await reviewer.reload()
  await flags(reviewer).getByText(flag.body, { exact: true }).waitFor()
  await flags(reviewer).locator(`a[href$="#note-${flag.id}"]`).click()
  await reviewer.locator(`#note-${flag.id}`).getByRole("link", { name: "Original revision 2", exact: true }).waitFor()
  await reviewer.goto(directory)
  const { services, ...clauses } = draft.clauses
  assert(services)
  const changed = { order: moved.order.filter(id => id !== "services"), clauses }
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 3, draft: changed })).status, "saved")
  await reviewer.reload()
  await flags(reviewer).getByRole("link", { name: /Removed clause/ }).waitFor()
  assert.equal(await setProjectArchived(pool, scope, 1, true), "saved")
  await reviewer.reload()
  await flags(reviewer).getByText(/No open flags/).waitFor()
  assert.equal(await countOpenClauseFlags(pool, scope), 1)
  assert.equal(await setProjectArchived(pool, scope, 2, false), "saved")

  const current = await readOrganisationIsolation(pool, scope)
  assert.equal(await changeOrganisationIsolation(pool, scope, current.version, true), "saved")
  assert.equal(await countOpenClauseFlags(pool, scope), null)
  await owner.goto(origin + "/workspace")
  assert.equal(await count.count(), 0)
  await reviewer.reload()
  await flags(reviewer).getByText(flag.body, { exact: true }).waitFor()
} finally {
  await Promise.all([browser.close(), pool.end()])
}
