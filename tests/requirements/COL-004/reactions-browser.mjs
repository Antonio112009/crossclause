// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { removeClause } from "../../../src/lib/contract.ts"
import { listClauseReactions, setClauseReaction } from "../../../src/server/clause-reactions.ts"
import { createClauseNote } from "../../../src/server/contract-notes.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { listProjectAccess } from "../../../src/server/project-access.ts"
import { createProject, setProjectArchived } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const button = (parent, name) => parent.getByRole("button", { name, exact: true })
const reactions = page => page.getByRole("form", { name: "React to note", exact: true })

try {
  const owner = await browser.newPage()
  const reviewer = await browser.newPage()
  for (const page of [owner, reviewer]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = owner.url()
  const scope = { organisationId: new URL(workspace).pathname.split("/")[2], actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID,
    projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Reaction fixture project"))
  assert(await createContract(pool, scope, "Synthetic reactions agreement", { id: "sow", version: 1 }))
  const initial = await readContract(pool, scope)
  const clause = initial.draft.order[0]
  const noteId = randomUUID()
  assert(await createClauseNote(pool, scope, { id: noteId, revision: 1, clause, reason: "note",
    body: "Synthetic evidence to discuss before sending." }))

  const project = workspace + "/projects/" + scope.projectId
  await owner.goto(project + "/people")
  const invitee = { email: "reviewer@example.test", name: "Synthetic Reviewer", role: "reviewer", password }
  await registerColleague(owner, reviewer, invitee)
  await enrolFirstSession(reviewer, { origin, ...invitee })
  const access = (await listProjectAccess(pool, scope)).find(item => item.email === invitee.email)
  assert(access)
  const reviewScope = { ...scope, actorId: access.id }
  const contract = project + "/contracts/" + scope.contractId
  const notes = contract + "/notes"
  await owner.goto(notes)
  await button(reactions(owner), "Useful").click()
  await button(reactions(owner), "Useful · 1").waitFor()
  assert.equal(await button(reactions(owner), "Useful · 1").getAttribute("aria-pressed"), "true")
  const [original] = await listClauseReactions(pool, scope)
  assert.equal(original.mine, true)
  assert.equal(original.author, "Browser Owner")
  assert.equal(await setClauseReaction(pool, scope, { noteId, kind: "useful", active: true }), "saved")
  assert.deepEqual(await listClauseReactions(pool, scope), [original])

  await reviewer.goto(notes)
  assert.equal(await button(reactions(reviewer), "Useful · 1").getAttribute("aria-pressed"), "false")
  await button(reactions(reviewer), "Useful · 1").click()
  await button(reactions(reviewer), "Useful · 2").waitFor()
  await button(reactions(reviewer), "Acknowledged").click()
  await button(reactions(reviewer), "Acknowledged · 1").waitFor()
  await reviewer.getByText("Reaction details", { exact: true }).click()
  await reviewer.getByText(/^Browser Owner · Useful ·/).waitFor()
  assert.equal(await reviewer.getByText(/^Synthetic Reviewer · /).count(), 2)

  await owner.reload()
  await button(reactions(owner), "Useful · 2").click()
  await button(reactions(owner), "Useful · 1").waitFor()
  assert.equal(await button(reactions(owner), "Useful · 1").getAttribute("aria-pressed"), "false")
  const current = await listClauseReactions(pool, reviewScope)
  assert.deepEqual(current.map(item => [item.kind, item.mine]), [["useful", true], ["acknowledged", true]])
  assert.equal((await readContract(pool, scope)).revision, 1)
  assert.deepEqual(await listClauseReactions(pool, { ...scope, projectId: randomUUID() }), [])
  assert.equal(await setClauseReaction(pool, reviewScope, {
    noteId: randomUUID(), kind: "useful", active: true,
  }), null)

  assert.equal((await saveContract(pool, scope, {
    requestId: randomUUID(), base: 1, draft: removeClause(initial.draft, clause),
  })).status, "saved")
  await reviewer.reload()
  const removed = reviewer.getByRole("region", { name: "Removed clauses", exact: true })
  await button(removed, "Useful · 1").waitFor()
  assert.equal(await button(removed, "Useful · 1").getAttribute("aria-pressed"), "true")
  assert.equal(await setProjectArchived(pool, scope, 1, true), "saved")
  await reviewer.reload()
  await removed.getByText("2 reactions", { exact: true }).waitFor()
  assert.equal(await removed.getByRole("button", { name: /Useful|Acknowledged/ }).count(), 0)
  assert.equal(await setClauseReaction(pool, reviewScope, { noteId, kind: "useful", active: false }), null)
  assert.deepEqual(await listClauseReactions(pool, reviewScope), current)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
