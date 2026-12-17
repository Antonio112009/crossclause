// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { chromium } from "playwright"
import { Pool } from "pg"
import { createContract } from "../../../src/server/contracts.ts"
import { recordDraftingDecision } from "../../../src/server/drafting-decisions.ts"
import { changeOrganisationIsolation } from "../../../src/server/organisation-isolation.ts"
import { createProject, setProjectArchived } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const home = origin + "/workspace"
const questionLink = (page, count) => page.getByRole("link", { name: `${count} open drafting ${count === 1 ? "question" : "questions"}`, exact: true })

try {
  const owner = await browser.newPage()
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const organisation = owner.url()
  const organisationId = new URL(organisation).pathname.split("/")[2]
  const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
  const scope = { organisationId, actorId, projectId: randomUUID(), contractId: randomUUID() }
  const separate = { ...scope, projectId: randomUUID(), contractId: randomUUID() }
  const firstTitle = "Visible drafting questions fixture"
  const secondTitle = "Private drafting questions fixture"
  assert(await createProject(pool, scope, scope.projectId, "Visible questions project"))
  assert(await createProject(pool, separate, separate.projectId, "Private questions project"))
  assert(await createContract(pool, scope, firstTitle, { id: "sow", version: 1 }))
  assert(await createContract(pool, separate, secondTitle, { id: "nda", version: 1 }))
  const directory = organisation + "/questions"
  const project = organisation + "/projects/" + scope.projectId
  await owner.goto(home)
  assert.equal(await questionLink(owner, 6).count(), 0)
  await owner.goto(directory)
  await owner.getByRole("link", { name: firstTitle, exact: true }).waitFor()
  await owner.getByRole("link", { name: secondTitle, exact: true }).waitFor()

  const answer = { id: randomUUID(), revision: 1, question: "scope-exclusions", state: "answered", replaces: null,
    body: "Synthetic private answer for the project." }
  assert.equal(await recordDraftingDecision(pool, scope, answer), "saved")
  assert.equal(await recordDraftingDecision(pool, scope, { ...answer, id: randomUUID(), question: "acceptance-evidence",
    state: "deferred", body: null }), "saved")
  assert.equal(await changeOrganisationIsolation(pool, scope, 1, false), "saved")
  await owner.goto(home)
  await questionLink(owner, 4).click()
  await owner.waitForURL(directory)
  const active = owner.locator(".drafting-question-directory > li").filter({ hasText: firstTitle })
  assert.equal(await active.getByRole("listitem").count(), 1)
  await active.getByText("Who decides on changes and extra work?", { exact: true }).waitFor()
  assert.equal(await active.getByText(answer.body, { exact: true }).count(), 0)
  const draftLink = active.getByRole("link", { name: firstTitle, exact: true })
  assert.equal(new URL(await draftLink.getAttribute("href"), origin).href, project + "/contracts/" + scope.contractId)
  assert.equal(await recordDraftingDecision(pool, scope, { ...answer, id: randomUUID(), replaces: answer.id,
    state: "reopened", body: null }), "saved")
  await owner.goto(home)
  await questionLink(owner, 5).waitFor()

  const editor = await browser.newPage()
  const reader = await browser.newPage()
  for (const [page, colleague] of [[editor, { email: "editor@example.test", name: "Questions editor", role: "editor", password }],
    [reader, { email: "reader@example.test", name: "Questions reader", role: "reader", password }]]) {
    await owner.goto(project + "/people")
    await registerColleague(owner, page, colleague)
    await enrolFirstSession(page, { origin, ...colleague })
  }
  await editor.goto(home)
  assert.equal(await editor.getByRole("link", { name: /open drafting questions/ }).count(), 0)
  await editor.goto(directory)
  await editor.getByRole("link", { name: firstTitle, exact: true }).waitFor()
  assert.equal(await editor.getByRole("link", { name: secondTitle, exact: true }).count(), 0)
  assert.equal((await reader.request.get(directory)).status(), 404)

  assert.equal(await setProjectArchived(pool, scope, 1, true), "saved")
  await owner.goto(home)
  await questionLink(owner, 3).click()
  await owner.waitForURL(directory)
  await owner.getByRole("link", { name: secondTitle, exact: true }).waitFor()
  assert.equal(await owner.getByRole("link", { name: firstTitle, exact: true }).count(), 0)
  await editor.goto(directory)
  await editor.getByText("No open drafting questions in your editable drafts.", { exact: true }).waitFor()
} finally {
  await Promise.all([browser.close(), pool.end()])
}
